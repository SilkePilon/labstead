export const remove = String.raw`
answer() { say gone "$1" "$2" "$3"; }
enter() { cd -P "$1" 2>/dev/null && [ "$(pwd -P)" = "$1" ]; }
remove_one() {
  case $_path in "$ROOT"/* | /*) ;; *) answer refused 0 "$_path"; return ;; esac
  if [ "$ROOT" != / ]; then case $_path in "$ROOT"/*) ;; *) answer refused 0 "$_path"; return ;; esac; fi
  case "$_path/" in *//* | */../* | */./*) answer refused 0 "$_path"; return ;; esac
  _parent=${'$'}{_path%/*}; _name=${'$'}{_path##*/}
  [ -n "$_parent" ] || _parent=/
  enter "$_parent" || { answer missing 0 "$_path"; return; }
  [ "$(fact "$DEV" .)" = "$HOME_DEV" ] || { answer refused 0 "$_path"; return; }
  [ ! -L "./$_name" ] || { answer refused 0 "$_path"; return; }
  if [ "$_way" = inside ]; then
    [ -d "./$_name" ] || { answer missing 0 "$_path"; return; }
    enter "$_path" && [ "$(fact "$DEV" .)" = "$HOME_DEV" ] || { answer refused 0 "$_path"; return; }
    _was=$(du -xsk . 2>/dev/null | awk '{ print $1 * 1024 }')
    find . -xdev -type f ! -name '*lock' -exec rm -f {} +
    _is=$(du -xsk . 2>/dev/null | awk '{ print $1 * 1024 }')
    answer done "$((_was - _is))" "$_path"
    return
  fi
  [ -f "./$_name" ] || { answer missing 0 "$_path"; return; }
  [ "$(fact "$SIZE" "./$_name")" = "$_size" ] && [ "$(fact "$CHANGED" "./$_name")" = "$_changed" ] || { answer changed 0 "$_path"; return; }
  _freed=$(($(fact "$BLOCKS" "./$_name") * 512))
  if rm -f "./$_name" 2>/dev/null && [ ! -e "./$_name" ]; then answer done "$_freed" "$_path"; else answer failed 0 "$_path"; fi
}
remove() {
  HOME_DEV=$(fact "$DEV" "$ROOT")
  [ -n "$HOME_DEV" ] || { say end missing; return; }
  while IFS="$TAB" read -r _way _size _changed _path; do
    [ -n "$_way" ] && remove_one
  done <<EOF_PATHS
$PATHS
EOF_PATHS
  say end 0
}
`;
