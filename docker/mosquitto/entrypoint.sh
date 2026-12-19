#!/bin/sh
set -eu

PASSFILE="/mosquitto/config/passwordfile"

if [ -z "${MQTT_USER:-}" ] || [ -z "${MQTT_PASSWORD:-}" ]; then
  echo "MQTT_USER and MQTT_PASSWORD must be set in .env" >&2
  exit 1
fi

mosquitto_passwd -b -c "$PASSFILE" "$MQTT_USER" "$MQTT_PASSWORD"

exec /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf