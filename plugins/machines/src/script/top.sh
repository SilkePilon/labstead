if ps -eo pid=,user=,pcpu=,rss=,comm= >/dev/null 2>&1; then
  ps -eo pid=,user=,pcpu=,rss=,comm= | sort -rn -k4 | head -n 200
elif ps -axo pid=,user=,pcpu=,rss=,comm= >/dev/null 2>&1; then
  ps -axo pid=,user=,pcpu=,rss=,comm= | sort -rn -k4 | head -n 200
else
  for dir in /proc/[0-9]*; do
    rss=$(sed -n 's/^VmRSS:[^0-9]*\([0-9]*\).*/\1/p' "$dir/status" 2>/dev/null)
    [ -n "$rss" ] && echo "${dir##*/} - 0 $rss $(cat "$dir/comm" 2>/dev/null)"
  done | sort -rn -k4 | head -n 200
fi
