"""A pretend Bluetooth for starter/tools/logger.py: one logger, whose packets are in the file that PRETEND names."""
import asyncio
import json
import os

SERVICE = "af0f6710-90d1-4777-b219-2f6ac9ec0921"
packets = json.load(open(os.environ["PRETEND"], encoding="utf-8"))


class Device:
    name = address = "Pretend logger"


class Sent:
    service_uuids = [SERVICE.upper()]


class BleakScanner:
    @staticmethod
    async def find_device_by_filter(wanted, timeout, service_uuids):
        assert service_uuids == [SERVICE]
        return Device() if packets["connections"] and wanted(Device(), Sent()) else await asyncio.sleep(0.2)


class BleakClient:
    def __init__(self, device, disconnected_callback):
        self.gone = disconnected_callback
        self.hear = {}

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        pass

    async def start_notify(self, uuid, hear):
        self.hear[uuid[:8]] = hear

    async def write_gatt_char(self, uuid, command, response):
        assert uuid.startswith("86dbd266") and response
        assert command == bytes([1] + [0] * 8), "asks for the live description, from its start"
        connection = packets["connections"].pop(0)
        for part in connection:
            self.hear[part["to"]](None, bytearray.fromhex(part["hex"]))
        self.gone(self)
