mkdir -p "$folder" || exit 73
chmod 700 "$folder"
umask 077
[ -O "$folder" ] && [ ! -L "$folder" ] || { echo "$folder belongs to another user" >&2; exit 73; }
for dir in "$folder"/*/; do
  [ -e "${dir}started" ] && [ ! -e "${dir}ended" ] && alive "${dir%/}" && { echo "@running $(basename "$dir")"; exit 0; }
done
ls -1dt "$folder"/*/ 2>/dev/null | tail -n +6 | while read -r old; do rm -rf "$old"; done
here=$folder/$id
mkdir -p "$here"
printf '%s\n' "$job" >"$here/job.sh" || { echo '@full'; exit 74; }
: >"$here/log"
if [ "$me" = 0 ] && has systemd-run && [ -d /run/systemd/system ] &&
  systemd-run --quiet --collect --unit "labstead-$id" --property=KillMode=process sh -c "exec sh '$here/job.sh' >>'$here/log' 2>&1 </dev/null"; then :
elif has setsid; then setsid nohup sh "$here/job.sh" >>"$here/log" 2>&1 </dev/null &
elif has daemon; then daemon -f -o "$here/log" sh "$here/job.sh"
else nohup sh "$here/job.sh" >>"$here/log" 2>&1 </dev/null & fi
echo "@started $id"
