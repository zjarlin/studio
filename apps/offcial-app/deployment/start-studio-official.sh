#!/bin/sh
set -eu

cd /opt/studio-official
exec /opt/jdk-21/bin/java -jar current/application.jar -host=127.0.0.1
