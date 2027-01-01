here=$folder/$id
[ -d "$here" ] || { echo '@lost'; exit 0; }
at=$from
quiet=0
while :; do
  ended=
  [ -s "$here/ended" ] && ended=1
  size=$(($(wc -l <"$here/log")))
  if [ "$size" -gt "$at" ]; then
    sed -n "$((at + 1)),${size}p" "$here/log"
    at=$size
    quiet=0
  fi
  if [ -n "$ended" ]; then
    echo "@ended $(cat "$here/ended")"
    exit 0
  fi
  quiet=$((quiet + 1))
  if [ "$((quiet % 10))" = 5 ] && [ ! -s "$here/ended" ] && ! alive "$here"; then
    sleep 2
    [ -s "$here/ended" ] || { echo '@lost'; exit 0; }
  fi
  sleep 1
done
