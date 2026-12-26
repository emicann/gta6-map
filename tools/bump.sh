#!/bin/sh
# New version stamp for scripts and data so browsers fetch fresh copies after a change.
cd "$(dirname "$0")/.." && V=$(date +%Y%m%d%H%M) && sed -i "s/\?v=[0-9]*/?v=$V/g; s/GTA_V='[0-9]*'/GTA_V='$V'/" index.html && echo "$V"
