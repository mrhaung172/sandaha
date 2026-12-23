"""Restart the debug binary twice against a disposable PostgreSQL database."""
from contextlib import contextmanager, ExitStack
import os
from pathlib import Path
import subprocess
import time
import uuid

from smoke import Player, account, gate, request, smoke


@contextmanager
def backend():
    root = Path(__file__).resolve().parents[1]
    cmd = [str(root / 'target/debug/sandaha-server')]
    child = subprocess.Popen(cmd, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    try:
        for _ in range(100):
            assert child.poll() is None, 'backend stopped during startup'
            try:
                request('gate/status')
                break
            except OSError:
                time.sleep(.2)
        else:
            raise TimeoutError('backend startup')
        time.sleep(.6)
        with ExitStack() as stack:
            yield stack
        time.sleep(.4)
    finally:
        child.terminate()
        child.wait(timeout=10)


def snapshots(stack, cookies, rid):
    players = [Player(stack, cookie, rid) for cookie in cookies]
    states = [p.wait(2040) for p in players]
    return players, states


def main():
    test_url = os.environ['SANDAHA_TEST_DB_URL']
    assert os.environ['AUTH_SECRET'] and os.environ['GATE_PASSWORD']
    os.environ['DB_URL'] = test_url
    with backend() as stack:
        smoke()
        passed = gate()
        cookies = [account(passed, 'compat-' + uuid.uuid4().hex) for _ in range(5)]
        players = [Player(stack, c) for c in cookies]
        owner = players[0]
        owner.send(1002)
        room = owner.wait(2001)
        rid = room['roomId']
        for p in players[1:4]:
            p.send(1003, roomCode=room['roomCode'])
            p.wait(2001)
            p.send(1004, ready=True)
            p.wait(2004)
        owner.send(1008)
        game_id = owner.wait(2010)['gameId']
        dealer = owner.wait(2012)['seat']
        p = players[dealer]
        p.send(1101, score=5)
        hand = p.wait(2015)['hand']
        p.send(1102, trump='NONE')
        p.wait(2016)
        p.send(1103, cardIds=hand[:8])
        hand = p.wait(2017)['hand']
        p.send(1104, cardIds=hand[:1])
        p.wait(2021)
        other = (dealer + 1) % 4
        players[other].send(1107, gameId=game_id, trickNo=1)
        players[other].wait(2027)
        players[4].send(1002, solo=True, gameType='paohuzi')
        players[4].wait(2040)
        players[4].wait(2040)
        players[4].send(1106, auto=True)
        players[4].wait(2023)
        phz = players[4].wait(2040)
    with backend() as stack:
        assert request('auth/me', cookie=cookies[0])[0]['authenticated']
        assert request('health', cookie=passed)[0]['recoveredRooms'] >= 2
        players, states = snapshots(stack, cookies[:4], rid)
        assert states[dealer]['hand'] == hand[1:]
        assert states[other]['currentTrick'][0]['cardIds'] == hand[:1]
        assert 'bottom' not in states[other] and 'bigCalls' not in states[dealer]
        assert states[other]['bigCalls'] == [other]
        card = states[other]['selectable'][0]
        players[other].send(1104, cardIds=[card])
        players[other].wait(2021)
        phz_players, states = snapshots(stack, cookies[4:], phz['roomId'])
        assert states[0]['paohuzi']['step'] >= phz['paohuzi']['step']
        phz_players[0].send(1106, auto=True)
        phz_players[0].wait(2023)
        saved_step = phz_players[0].wait(2040)['paohuzi']['step']
        rust_cookie = account(gate(), 'rust-' + uuid.uuid4().hex)
    with backend() as stack:
        assert request('auth/me', cookie=rust_cookie)[0]['authenticated']
        players, states = snapshots(stack, cookies[:4], rid)
        assert states[other]['currentTrick'][1]['cardIds'] == [card]
        assert states[other]['bigCalls'] == [other]
        _, states = snapshots(stack, cookies[4:], phz['roomId'])
        assert states[0]['paohuzi']['step'] >= saved_step
    print('Two restarts, both game recoveries and cookies passed')


if __name__ == '__main__':
    main()
