const styles = [
  "https://tiles.openfreemap.org/styles/liberty",
  "https://tiles.openfreemap.org/styles/dark",
];

let ok = true;
for (const url of styles) {
  const res = await fetch(url);
  const json = await res.json();
  const pass = res.ok && json.version === 8;
  console.log(pass ? "OK" : "FAIL", url);
  ok &&= pass;
}
process.exit(ok ? 0 : 1);