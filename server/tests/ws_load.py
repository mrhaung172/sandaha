"""Local WebSocket load test. Requires a disposable SANDAHA_TEST_DB_URL."""
import argparse
import asyncio
import json
import math
import multiprocessing as mp
from concurrent.futures import ProcessPoolExecutor
import os
import subprocess
import time
from http.client import HTTPConnection
from pathlib import Path
from statistics import mean

import psutil
from websockets.asyncio.client import connect

CLOCK = time.perf_counter


def http(path, cookie='', body=None):
    conn = HTTPConnection('127.0.0.1', PORT, timeout=10)
    try:
        conn.request('GET' if body is None else 'POST', '/api/v1/' + path,
                     None if body is None else json.dumps(body),
                     {'Cookie': cookie, 'Content-Type': 'application/json'})
        response = conn.getresponse()
        data = json.load(response)
        if response.status != 200:
            raise RuntimeError(f'{path}: {response.status} {data}')
        return data, response.getheader('Set-Cookie', '').split(';')[0]
    finally:
        conn.close()


class Client:
    def __init__(self, ws):
        self.ws = ws
        self.seq = 0
        self.received = 0
        self.games = asyncio.Queue()
        self.results = asyncio.Queue()
        self.phz_steps = 0
        self.deltas = 0
        self.phz_bytes = 0
        self.reader = asyncio.create_task(self.read())

    async def read(self):
        async for raw in self.ws:
            msg = json.loads(raw)
            cmd, d = msg['cmd'], msg['data']
            self.received += 1
            if cmd == 9001 or cmd == 2100:
                raise RuntimeError(d)
            if cmd == 2001:
                self.room_code = d['roomCode']
            if cmd == 2012:
                self.games.put_nowait(d['seat'])
            if cmd == 2030:
                assert sum(p['score'] for p in d['seats']) == 0
                self.results.put_nowait(d)
            if cmd == 2040 and d.get('paohuzi'):
                self.step = d['paohuzi']['step']
            if cmd == 2041:
                assert d['paohuzi']['step'] == self.step + 1
                self.step = d['paohuzi']['step']
                self.deltas += 1
            if cmd == 2041 or (cmd == 2040 and d.get('paohuzi') and self.step > 0):
                self.phz_steps += 1
                self.phz_bytes += len(raw.encode())
            if cmd in (1000, 1001, 9002):
                assert d['clientTs' if cmd == 9002 else 'reqSeq'] == self.seq
                self.reply.set_result(CLOCK())

    async def call(self, cmd, **data):
        self.seq += 1
        if cmd == 9000:
            data['clientTs'] = self.seq
        self.reply = asyncio.get_running_loop().create_future()
        wire = json.dumps(dict(v=1, cmd=cmd, seq=self.seq, data=data))
        start = CLOCK()
        await self.ws.send(wire)
        done, _ = await asyncio.wait((self.reply, self.reader), timeout=15,
                                     return_when=asyncio.FIRST_COMPLETED)
        if self.reader in done:
            self.reader.result()
            raise RuntimeError('socket closed')
        if self.reply not in done:
            raise TimeoutError(f'no reply to {cmd}')
        return 1000 * (self.reply.result() - start)


async def join(players, game):
    await players[0].call(1002, gameType=game)
    for p in players[1:]:
        await p.call(1003, roomCode=players[0].room_code)
        await p.call(1004, ready=True)


async def match(players):
    samples = [await players[0].call(1008)]
    for n in range(1, 9):
        dealer = players[await asyncio.wait_for(players[0].games.get(), 15)]
        samples.append(await dealer.call(1101, score=5))
        samples.append(await dealer.call(1105))
        result = await asyncio.wait_for(players[0].results.get(), 15)
        assert result['roundNo'] == n
        if n != 8:
            samples.extend(await asyncio.gather(*(p.call(1015, gameId=result['gameId']) for p in players)))
    assert result['status'] == 'FINISHED'
    return samples


def init_worker(port, barrier):
    global PORT, BARRIER
    PORT = port
    BARRIER = barrier


async def run(args, pid, gate, worker):
    sockets = []
    limit = asyncio.Semaphore(max(1, 24 // args.workers))
    process = psutil.Process(pid)
    phases = {}

    async def login(i):
        async with limit:
            _, token = await asyncio.to_thread(http, 'auth/login', gate, {'username': f'load-{i}'})
            ws = await connect(f'ws://127.0.0.1:{PORT}/ws', compression=None, ping_interval=None,
                               additional_headers={'Cookie': gate + '; ' + token}, close_timeout=2)
            p = Client(ws)
            sockets.append(p)
            await p.call(1001, phzDelta=args.delta)
            return p

    async def burst(cmd):
        result = []
        for _ in range(args.waves):
            result.extend(await asyncio.gather(*(p.call(cmd) for p in players)))
        return result

    async def play():
        rounds = await asyncio.gather(*(match(row) for row in tables))
        return [dt for times in rounds for dt in times]

    async def measure(name, work):
        rss = []
        async def monitor():
            while True:
                rss.append(process.memory_info().rss)
                await asyncio.sleep(.05)

        BARRIER.wait()
        process.cpu_percent()
        start = CLOCK()
        monitor_task = asyncio.create_task(monitor())
        try:
            samples = await work
            end = CLOCK()
            BARRIER.wait()
            phases[name] = (start, end, samples, process.cpu_percent()/100, max(rss)/2**20)
        finally:
            monitor_task.cancel()

    try:
        per_worker = args.tables * 4 // args.workers
        players = await asyncio.gather(*(login(i + worker * per_worker) for i in range(per_worker)))
        tables = [players[i:i+4] for i in range(0,len(players),4)]
        await asyncio.gather(*(join(t,args.game) for t in tables))
        BARRIER.wait()
        if worker == 0:
            health, _ = http('health', gate)
            assert health['online'] == args.tables * 4
            print(json.dumps(dict(connections=health['online'], tables=args.tables, game=args.game,
                                  workers=args.workers, rssMiB=round(process.memory_info().rss/2**20, 2))), flush=True)
        await measure('ping',burst(9000))
        await measure('snapshot',burst(1009))
        if args.game == 'sandaha':
            await measure('eightRounds',play())
        else:
            await asyncio.gather(*(row[0].call(1008) for row in tables))
            await asyncio.gather(*(p.call(1106, auto=True) for p in players))
            await asyncio.sleep(args.seconds)
            assert all(p.phz_steps for p in players)
            assert all(bool(p.deltas) == args.delta for p in players)
        BARRIER.wait()
        health, _ = http('health',gate)
        assert health['online'] == args.tables * 4 and health['persistErrors'] == 0
        assert not health.get('ws',{}).get('droppedFrames',0)
        assert not health.get('ws',{}).get('writeErrors',0)
        if args.game == 'sandaha':
            assert health['persistEvents'] == args.tables * 8 * 3
        for p in players:
            if p.reader.done():
                p.reader.result()
                raise RuntimeError('disconnected')
        BARRIER.wait()
        return phases, health, sum(p.phz_steps for p in players), sum(p.phz_bytes for p in players)
    except BaseException:
        BARRIER.abort()
        raise
    finally:
        for p in sockets:
            p.reader.cancel()
        await asyncio.gather(*(p.reader for p in sockets), return_exceptions=True)
        await asyncio.gather(*(p.ws.close() for p in sockets))


def worker_main(*args):
    return asyncio.run(run(*args))


def report(results):
    for name in results[0][0]:
        batches = [r[0][name] for r in results]
        elapsed = max(b[1] for b in batches) - min(b[0] for b in batches)
        samples = sorted(t for b in batches for t in b[2])
        def percentile(q):
            return round(samples[math.ceil(len(samples)*q)-1], 2)
        print(json.dumps(dict(phase=name, requests=len(samples), seconds=round(elapsed, 3),
                              requestsPerSec=round(len(samples)/elapsed), p50Ms=percentile(.50),
                              p95Ms=percentile(.95), p99Ms=percentile(.99), meanMs=round(mean(samples), 2),
                              cpuCores=round(batches[0][3], 2), peakRssMiB=round(max(b[4] for b in batches), 2))))
    steps = sum(r[2] for r in results)
    if steps:
        print(json.dumps(dict(phzFrames=steps, bytesPerSeatUpdate=round(sum(r[3] for r in results)/steps))))
    print(json.dumps(results[0][1]))
if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--binary',default=Path(__file__).resolve().parents[1]/'target/release/sandaha-server')
    parser.add_argument('--tables',type=int,default=64)
    parser.add_argument('--workers',type=int,default=4)
    parser.add_argument('--waves',type=int,default=5)
    parser.add_argument('--game',choices=['sandaha','paohuzi'],default='sandaha')
    parser.add_argument('--seconds',type=int,default=8)
    parser.add_argument('--delta',action='store_true')
    options = parser.parse_args()
    if options.tables <= 0 or options.workers <= 0 or options.tables % options.workers or options.waves <= 0:
        parser.error('tables, workers and waves must be positive; tables must be divisible by workers')
    env = dict(os.environ, DB_URL=os.environ['SANDAHA_TEST_DB_URL'], SERVER_ADDRESS='127.0.0.1',
               SERVER_PORT='0', AUTH_SECRET=os.urandom(32).hex(), GATE_PASSWORD=os.urandom(16).hex())
    child = subprocess.Popen([str(options.binary)], env=env, stdout=subprocess.PIPE, text=True,
                             creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    try:
        banner = child.stdout.readline()
        PORT = int(banner.rsplit(':',1)[1])
        challenge = http('gate/status')[0]['challenge']
        time.sleep(.25)
        _, cookie = http('gate/verify',body=dict(challengeId=challenge['id'],password=env['GATE_PASSWORD'],
                                                  clicked=True,pressMs=100,elapsedMs=250))
        ctx = mp.get_context('spawn')
        sync = ctx.Barrier(options.workers, timeout=60)
        with ProcessPoolExecutor(options.workers, mp_context=ctx, initializer=init_worker,
                                 initargs=(PORT, sync)) as pool:
            jobs = [pool.submit(worker_main, options, child.pid, cookie, i) for i in range(options.workers)]
            report([job.result() for job in jobs])
    finally:
        child.terminate()
        child.wait(timeout=10)
