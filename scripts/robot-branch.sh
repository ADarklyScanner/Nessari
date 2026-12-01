#!/data/data/com.termux/files/usr/bin/bash
# Which branch of her code this phone follows, and anything else on the phone that would get her code another way
# (and so could put main back behind robot-update's back).
#   robot-branch        say which branch, which version is on the phone, and list anything that gets her code itself
#   robot-branch fix    make each of those run robot-update instead (each file changed is kept as <file>.bak first)
# robot-update <branch> picks the branch (kept in ~/.robot-branch); robot-update main goes back. robot-go follows it.
BRF="$HOME/.robot-branch"; SRC="$HOME/darkly-robot"
BR=$(head -1 "$BRF" 2>/dev/null | tr -d '[:space:]'); [ -n "$BR" ] || BR=main
echo "Her code follows: $BR"
HAVE=$(git -C "$SRC" log --oneline -1 2>/dev/null | cut -c1-90); echo "On this phone:    ${HAVE:-no copy of her code yet (robot-update gets it)}"

# A line gets her code itself if it pulls, fetches, clones or resets, or downloads, or runs her installer, and names her
# code (her repo, its copy on the phone, or install.sh). robot-update itself is left alone.
FETCH='git[^#]*(pull|fetch|clone|reset)|curl|wget|install\.sh'
HERS='Nessari|darkly-robot|darkly-agent|install\.sh'
found=0
for f in "$HOME"/.shortcuts/* "$HOME"/.shortcuts/tasks/* "$HOME"/.termux/boot/* "$HOME"/.bashrc "$HOME"/.bash_profile "$HOME"/.profile "$PREFIX"/etc/bash.bashrc "$PREFIX"/bin/*; do
  [ -f "$f" ] && [ ! -L "$f" ] || continue                     # (robot-* in $PREFIX/bin are links to her own scripts)
  case "$f" in *.bak) continue;; esac
  lines=$(grep -nE "$FETCH" "$f" 2>/dev/null | grep -E "$HERS" | grep -v 'robot-update')
  [ -n "$lines" ] || continue
  found=1; echo; echo "$f gets her code itself:"; echo "$lines" | sed 's/^/   line /'
  if [ "$1" = fix ]; then
    cp -p "$f" "$f.bak"
    nums=$(echo "$lines" | cut -d: -f1 | tr '\n' ' ')
    awk -v nums=" $nums " '{ if (index(nums, " " NR " ")) print "robot-update   # (was: " $0 ")"; else print }' "$f.bak" > "$f.new" && cat "$f.new" > "$f" && rm -f "$f.new"
    echo "   → now runs robot-update instead (the old one is $f.bak)"
  fi
done
if [ "$found" = 0 ]; then echo "Nothing else on this phone gets her code: robot-update (and robot-go, which uses it) are the only ways, and both follow $BR."
elif [ "$1" != fix ]; then echo; echo "robot-branch fix makes each of these run robot-update instead, so they follow $BR too."; fi
