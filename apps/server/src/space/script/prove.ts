export const prove = String.raw`
sample() {
  for _at in 0 "$(($2 / 131072))" "$(($2 / 65536 - 1))"; do dd if="$1" bs=65536 skip="$_at" count=1 2>/dev/null; done | cksum
}
prove() {
  while IFS="$TAB" read -r _way _size _one _two; do
    [ -n "$_way" ] || continue
    if [ "$_way" = core ]; then
      _magic=$(dd if="$_one" bs=18 count=1 2>/dev/null | od -An -tx1 | tr -d ' \n')
      case $_magic in 7f454c46????????????????????????0400 | 7f454c46????????????????????????0004) say proof yes "$_one" ;; *) say proof no "$_one" ;; esac
      continue
    fi
    _answer=no
    if [ -f "$_one" ] && [ -f "$_two" ] && [ ! -L "$_one" ] && [ ! -L "$_two" ]; then
      if [ "$(fact "$SIZE" "$_one")" = "$_size" ] && [ "$(fact "$SIZE" "$_two")" = "$_size" ]; then
        [ "$(sample "$_one" "$_size")" = "$(sample "$_two" "$_size")" ] && _answer=yes
      fi
    fi
    say proof "$_answer" "$_one" "$(fact "$READ" "$_one")"
  done <<EOF_PAIRS
$PAIRS
EOF_PAIRS
  say end 0
}
`;
