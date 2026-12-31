"""Runs starter/tools/simulator.py with a pretend radio, so a test can be the phone.

A third argument is the address its page is at, as with --lan.
A line in is {"write": hex} or {"listen": true}. A line out is what the simulator sends: {"to": the start of a characteristic's id, "hex": bytes}, or {"service": whether a phone can find it}.
"""
import asyncio
import json
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "starter/tools"))
import simulator

ROOM = 20  # what the smallest Bluetooth link carries


def out(**line):
    print(json.dumps(line), flush=True)


class PretendRadio:
    def __init__(self, asked):
        self.listening = False
        loop = asyncio.get_running_loop()

        def read():
            for line in sys.stdin:
                said = json.loads(line)
                if "write" in said:
                    loop.call_soon_threadsafe(asked, "phone", ROOM, bytes.fromhex(said["write"]))
                else:
                    self.listening = said["listen"]

        threading.Thread(target=read, daemon=True).start()

    async def start(self, name):
        out(service=True, name=name)

    async def stop(self):
        self.listening = False
        out(service=False)

    def listeners(self):
        return int(self.listening)

    async def send(self, uuid, data, to=None):
        assert len(data) <= ROOM
        out(to=uuid[:8], hex=data.hex())
        return True


kind, path, *lan = sys.argv[1:]
try:
    device = simulator.Device(*simulator.read_log(path)) if kind == "replay" else simulator.Device(simulator.load(Path(path)), keep=Path(path))
    status = {"text": ""}
    out(page=simulator.open_page(device, status, 0, *([lan[0], lambda link: f"<svg>{link}</svg>"] if lan else [])), standard={id: s[:2] for id, s in simulator.STANDARD.items()}, registry=simulator.REGISTRY)
    asyncio.run(simulator.serve(device, simulator.NAME, status, radio_for=PretendRadio))
except simulator.Stop as e:
    sys.exit(str(e))
