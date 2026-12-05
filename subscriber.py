"""
Smart Parking - laptop subscriber
Subscribes to the local Mosquitto broker and reacts to every message
the ESP32 publishes: spot status, gate events and device status.

Install once:   pip install paho-mqtt
Run:            python subscriber.py
"""

from datetime import datetime
import paho.mqtt.client as mqtt

BROKER = "localhost"          # the Mosquitto broker on this laptop
PORT = 1883
TOPIC = "najah/parking/A/#"   # every topic of parking lot A

# Latest known state, updated from the messages
spots = {}                    # e.g. {"P1": "occupied", "P2": "free"}
device = "unknown"


def now():
    return datetime.now().strftime("%H:%M:%S")


def show_summary():
    free = sum(1 for s in spots.values() if s == "free")
    states = ", ".join(f"{name}={state}" for name, state in sorted(spots.items()))
    print(f"           [{states}]  free spots: {free}/{len(spots)}")


def on_connect(client, userdata, flags, reason_code, properties):
    if reason_code == 0:
        print(f"{now()}  Connected to broker {BROKER}:{PORT}")
        client.subscribe(TOPIC, qos=1)
        print(f"{now()}  Subscribed to {TOPIC}\n")
    else:
        print(f"{now()}  Connection failed: {reason_code}")


def on_message(client, userdata, msg):
    global device
    topic = msg.topic                      # e.g. najah/parking/A/P1
    value = msg.payload.decode()           # e.g. occupied
    name = topic.split("/")[-1]            # last part: P1, P2, gate, device

    if name == "device":
        device = value
        if value == "offline":
            print(f"{now()}  ALERT: ESP32 is OFFLINE - data may be outdated")
        else:
            print(f"{now()}  ESP32 is online")

    elif name == "gate":
        messages = {
            "opened": "Gate OPENED - car entering",
            "closed": "Gate closed",
            "full":   "Parking is FULL - gate stayed closed",
            "denied": "ALERT: unknown card - access denied",
        }
        print(f"{now()}  {messages.get(value, 'Gate: ' + value)}")

    elif name.startswith("P"):
        spots[name] = value
        if value == "unknown":
            print(f"{now()}  ALERT: sensor {name} not responding")
        else:
            print(f"{now()}  Spot {name} is now {value}")
        show_summary()

    else:
        print(f"{now()}  {topic} = {value}")


def on_disconnect(client, userdata, flags, reason_code, properties):
    print(f"{now()}  Disconnected from broker (reason {reason_code}), retrying...")


client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="laptop-subscriber")
client.on_connect = on_connect
client.on_message = on_message
client.on_disconnect = on_disconnect

client.connect(BROKER, PORT)
client.loop_forever()                      # wait for messages; reconnects automatically
