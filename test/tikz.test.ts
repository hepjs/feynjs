import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stockDocument,toTikz } from "../src/page.ts";

// toTikz output must compile with plain pdflatex and TikZ-Feynman, at any size.

const SUSY = readFileSync("examples/susy.feyn", "utf8");

test("TikZ replays every scene primitive, preserving line widths at the requested scale",()=>{
  const scene=stockDocument(SUSY).scene;
  for(const unit of [1,2]) {
    const output=toTikz(SUSY,{unit,standalone:false});
    assert.equal(output.split("\\begin{scope}").length-1,scene.nodes.length);
    const scale=Number(output.match(/x=([.\d]+)bp/)![1]);
    assert.ok(Math.abs(scale-unit*72/2.54/40)<1e-4);
    assert.equal(output.split("line width=").length-1,scene.nodes.filter(n=>n.paint.stroke).length);
    assert.doesNotMatch(output,/feynmandiagram|NaN|Infinity/);
  }
  assert.throws(()=>toTikz(SUSY,{unit:0}));
});

const TEX = texCompiler();

test("every example compiles with TeX (pdflatex, or tectonic from pixi), at tiny, small and full size", { skip: !TEX && "no pdflatex or tectonic" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "feynjs-tikz-"));
  const failures: string[] = [];
  for (const file of readdirSync("examples").filter((f) => f.endsWith(".feyn"))) {
    for (const unit of [0.3, 0.6, 1.6]) {
      const name = `${file.replace(/\W/g, "_")}_${String(unit).replace(".", "_")}`;
      writeFileSync(join(dir, `${name}.tex`), toTikz(readFileSync(join("examples", file), "utf8"), { unit }));
      try { execFileSync(TEX!.command, [...TEX!.args, `${name}.tex`], { cwd: dir, stdio: "ignore" }); }
      catch { failures.push(`${file} at ${unit} cm: ${firstError(join(dir, `${name}.log`))}`); }
    }
  }
  assert.deepEqual(failures, []);
});

test("every published diagram in the corpus compiles (40 to a document: pdfTeX's memory is fixed)", { skip: !TEX && "no pdflatex or tectonic" }, () => {
  // (the corpus carries what the examples do not: CSS and #hex colours, \text and \boldsymbol labels)
  const files = execFileSync("git", ["ls-files", "validation/atlas/*.feyn"]).toString().trim().split("\n");
  const pictures = files.map((file) => toTikz(readFileSync(file, "utf8"), { standalone: false })).filter((p) => !p.includes("\\begin{tabular}"));
  const dir = mkdtempSync(join(tmpdir(), "feynjs-corpus-"));
  const failures: string[] = [];
  for (let start = 0; start < pictures.length; start += 40) {
    const name = `corpus${start}`;
    writeFileSync(join(dir, `${name}.tex`), ["\\documentclass{article}", "\\usepackage{amsmath}", "\\usepackage{tikz-feynman}",
      "\\tikzfeynmanset{compat=1.1.0}", "\\begin{document}", ...pictures.slice(start, start + 40), "\\end{document}", ""].join("\n"));
    try { execFileSync(TEX!.command, [...TEX!.args, `${name}.tex`], { cwd: dir, stdio: "ignore", timeout: 300000 }); }
    catch { failures.push(`diagrams ${start}-${start + 39}: ${firstError(join(dir, `${name}.log`))}`); }
  }
  assert.deepEqual(failures, []);
});

/** pdflatex where TeX Live is installed, else tectonic (pixi's TeX, on every platform). */
function texCompiler(): { command: string; args: string[] } | undefined {
  const runs = (command: string) => { try { execFileSync(command, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };
  if (runs("pdflatex")) return { command: "pdflatex", args: ["-interaction=nonstopmode", "-halt-on-error"] };
  if (runs("tectonic")) return { command: "tectonic", args: ["--keep-logs", "--keep-intermediates", "--chatter", "minimal"] }; // (keeping what a document writes: the feynjs package's sources)
  return undefined;
}

function firstError(log: string): string {
  try { return readFileSync(log, "utf8").split("\n").find((line) => line.startsWith("!")) ?? "no error line"; } catch { return "no log"; }
}
