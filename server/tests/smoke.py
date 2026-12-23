"""Run against an isolated local server with websockets 13.1. Creates users and game history."""
import json
import os
import time
import uuid
from contextlib import ExitStack
from urllib.request import Request, ProxyHandler, build_opener
from urllib.error import HTTPError

from websockets.exceptions import InvalidStatus
from websockets.sync.client import connect

HOST = '127.0.0.1:' + os.environ['SERVER_PORT']
HTTP = build_opener(ProxyHandler({}))


def request(path, data=None, cookie='', status=200):
    req = Request('http://' + HOST + '/api/v1/' + path,
                  data=None if data is None else json.dumps(data).encode(),
                  headers={'Content-Type': 'application/json', 'Cookie': cookie})
    try:
        response = HTTP.open(req, timeout=5)
    except HTTPError as e:
        response = e
    with response:
        body = json.load(response)
        assert response.status == status, (path, response.status, body)
        return body, response.headers.get('Set-Cookie', '').split(';')[0]


def gate():
    assert request('health', status=403)[0]['code'] == 40301
    challenge = request('gate/status')[0]['challenge']
    time.sleep(.25)
    data = dict(challengeId=challenge['id'], password=os.environ['GATE_PASSWORD'],
                clicked=True, pressMs=100, elapsedMs=250)
    result, cookie = request('gate/verify', data)
    assert result['passed']
    assert not request('gate/verify', data, status=401)[0]['ok']
    return cookie


def account(gate_cookie, name):
    auth, token = request('auth/login', {'username': name}, gate_cookie)
    cookie = gate_cookie + '; ' + token
    assert request('auth/me', cookie=cookie)[0]['user'] == auth['user']
    return cookie


class Player:
    def __init__(self, stack, cookie, resume=''):
        self.cookie = cookie
        self.ws = stack.enter_context(connect('ws://' + HOST + '/ws',
                                             additional_headers={'Cookie': cookie}, close_timeout=2))
        self.seq = 0
        self.send(1001, resumeRoomId=resume)
        assert bool(self.wait(1001).get('resumed')) == bool(resume)

    def send(self, cmd, **data):
        self.seq += 1
        self.ws.send(json.dumps(dict(cmd=cmd, seq=self.seq, data=data, v=1)))

    def wait(self, cmd):
        while True:
            msg = json.loads(self.ws.recv(timeout=6))
            if msg['cmd'] == cmd:
                return msg['data']
            assert msg['cmd'] != 9001, msg


def multiplayer(stack, cookies):
    players = [Player(stack, cookie) for cookie in cookies]
    owner = players[0]
    owner.send(1002, baseStake=1, totalRounds=8)
    room = owner.wait(2001)
    code = room['roomCode']
    assert request('rooms?keyword=' + code, cookie=owner.cookie)[0]['rooms'][0]['roomId'] == room['roomId']
    for i, p in enumerate(players[1:], 1):
        p.send(1003, roomCode=code)
        assert p.wait(2001)['yourSeat'] == i
        p.send(1004, ready=True)
        assert p.wait(2004)['ready']
    players[1].send(1013, roomCode=code)
    assert players[1].wait(9001)['code'] == 20004
    owner.send(1008)
    hands = [p.wait(2011)['hand'] for p in players]
    assert len(set(sum(hands, []))) == 84
    dealer = owner.wait(2012)['seat']
    players[dealer].send(1101, score=5)
    for i, p in enumerate(players):
        data = p.wait(2015)
        assert ('hand' in data) == (dealer == i)
        assert ('bottom' in data) == (dealer == i)
    players[dealer].send(1105)
    for p in players:
        result = p.wait(2030)
        assert result['status'] == 'SETTLING' and result['settlement']['surrender']
        assert sum(s['score'] for s in result['seats']) == 0
        history = request('users/me/room-scores', cookie=p.cookie)[0]['rooms'][0]
        assert history['players'][0]['isMe'] and len(history['players']) == 4
        assert history['records'][0]['gameId'] == result['gameId']
        p.send(1015, gameId=result['gameId'])
    assert owner.wait(2010)['roundNo'] == 2
    owner.send(1012)
    owner.wait(1000)
    return room['roomId']


def smoke():
    try:
        with connect('ws://' + HOST + '/ws'):
            raise AssertionError('WebSocket accepted without the gate cookie')
    except InvalidStatus as exc:
        assert exc.response.status_code == 403
    passed = gate()
    assert request('rule-profiles', cookie=passed)[0][0]['profileId'] == 'hunan_standard'
    request('users/me/room-scores', cookie=passed, status=401)
    cookies = [account(passed, 'test-' + uuid.uuid4().hex) for _ in range(4)]
    with ExitStack() as stack:
        rid = multiplayer(stack, cookies)
        owner = Player(stack, cookies[0], rid)
        assert owner.wait(2040)['roundNo'] == 2
    with ExitStack() as stack:
        p = Player(stack, cookies[0])
        p.send(1002, gameType='paohuzi', redBlack=False, solo=True)
        p.wait(2040)
        snapshot = p.wait(2040)
        assert snapshot['gameType'] == 'paohuzi' and not snapshot['redBlack']
        assert len(snapshot['hand']) in (14, 15)
        p.send(1106, auto=True)
        assert p.wait(2023)['auto']
        assert p.wait(2040)['paohuzi']['step'] == 1
        p.send(1005)
        p.wait(1000)
    health = request('health', cookie=passed)[0]
    assert health['persistErrors'] == 0 and health['ws']['droppedFrames'] == 0
    assert health['latency']['command']['count'] > 0
    assert health['latency']['persist']['count'] > 0
    assert health['latency']['timerAction']['count'] > 0
    assert health['dbPool']['size'] <= health['dbPool']['max']
    assert request('auth/logout', {}, cookies[0])[1] == 'sd_token='
    print('HTTP, cookies, WebSocket, four players, settlement, scores, next round, resume and solo bots passed')


if __name__ == '__main__':
    smoke()
