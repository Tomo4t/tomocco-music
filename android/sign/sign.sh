#!/bin/bash
# Signs a new Tomocco Music for Android with its permanent key, on the computer that has the key:
#   bash sign.sh ["the key's zip or folder"]      (without it, it looks in Downloads, Desktop, Documents and your home folder)
# The key and its password stay on this computer and are never shown. Nothing is uploaded.
set -eu
umask 077
here=$(cd "$(dirname "$0")" && pwd)
known=03fdb8af7bb226dde6c34a532517ccb0bdd13e64f68b402c79ba87e964243166 # the key of version 1.0.0 (its public fingerprint)
in=$here/TomoccoMusic-unsigned.apk; out=$here/TomoccoMusic.apk
stop() { echo "STOP: $*"; exit 1; }
for f in TomoccoMusic-unsigned.apk apksigner.jar info.json; do [ -f "$here/$f" ] || stop "missing $f next to this script"; done
java=
for j in "$(/usr/libexec/java_home 2>/dev/null || true)" "${JAVA_HOME:-}" \
  "/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
  /Applications/Unity/Hub/Editor/*/PlaybackEngines/AndroidPlayer/OpenJDK /opt/homebrew/opt/openjdk* /usr/lib/jvm/*; do
  if [ -x "$j/bin/java" ] && "$j/bin/java" -version >/dev/null 2>&1; then java=$j/bin/java; break; fi
done
[ -n "$java" ] || stop "no Java on this computer"
tmp=$(mktemp -d)
trap 'rm -rf "${tmp:?}"' EXIT
key=${1:-}
if [ -z "$key" ]; then
  while IFS= read -r f; do key=$f; break; done < <(find "$HOME/Downloads" "$HOME/Desktop" "$HOME/Documents" "$HOME" -maxdepth 2 \( -name 'Tomocco signing key*.zip' -o -name 'tomocco-android.jks' \) 2>/dev/null)
fi
[ -n "$key" ] && [ -e "$key" ] || stop "the key wasn't found. Run it again with the key's zip behind it: bash sign.sh \"/where/it/is/Tomocco signing key keep private.zip\""
case $key in
  *.zip) unzip -q -o "$key" -d "$tmp/key"; box=$(dirname "$(find "$tmp/key" -name keystore.properties | head -1)") ;;
  *.jks) box=$(dirname "$key") ;;
  *) box=$key ;;
esac
props=$box/keystore.properties
[ -f "$props" ] || stop "keystore.properties isn't with the key"
of() { sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$props" | tr -d '\r' | head -1; }
jks=$box/$(basename "$(of file)"); [ -f "$jks" ] || stop "the key file isn't with keystore.properties"
of password > "$tmp/p"
rm -f "$out" "$here/android.json"
"$java" -jar "$here/apksigner.jar" sign --ks "$jks" --ks-key-alias "$(of alias)" --ks-pass "file:$tmp/p" --out "$tmp/signed.apk" "$in"
"$java" -jar "$here/apksigner.jar" verify --print-certs "$tmp/signed.apk" 2>/dev/null | grep -q "${KNOWN_KEY:-$known}" || stop "this isn't the key of the version people have. Phones would refuse the update"
cp "$tmp/signed.apk" "$out"
sum=$( (shasum -a 256 "$out" 2>/dev/null || sha256sum "$out") | cut -d' ' -f1)
size=$(wc -c < "$out" | tr -d ' ')
# the small file that tells phones about the new version
sed -e "s/\"SIZE\"/$size/" -e "s/SHA256/$sum/" "$here/info.json" > "$here/android.json"
chmod 644 "$out" "$here/android.json"
echo "Done, signed with the right key. Two files to upload: TomoccoMusic.apk and android.json"
echo "in $here"
