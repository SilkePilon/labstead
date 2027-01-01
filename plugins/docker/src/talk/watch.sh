mark=$1
IFS= read -r _ && exit 0
marked() {
  for folder in /proc/[0-9]*; do
    grep -q "$mark" "$folder/environ" 2>/dev/null && echo "${folder#/proc/}"
  done
}
parent() {
  IFS= read -r line 2>/dev/null <"/proc/$1/stat" || return
  set -- ${line##*) }
  echo "$2"
}
gone() {
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    [ -e "/proc/$1" ] || return 0
    sleep 0.1 2>/dev/null || sleep 1
  done
}
round=0
while [ "$round" -lt 20 ]; do
  round=$((round + 1))
  all=$(marked)
  [ -n "$all" ] || exit 0
  parents=' '
  for one in $all; do parents="$parents$(parent "$one") "; done
  for one in $all; do
    case $parents in *" $one "*) continue ;; esac
    above=$(parent "$one")
    kill -TERM "$one" 2>/dev/null
    gone "$one"
    for other in $all; do [ "$other" = "$above" ] && kill -TERM "$above" 2>/dev/null; done
  done
done
kill -KILL $(marked) 2>/dev/null
exit 0
