// Optional Playground client. Only the source text crosses the engine boundary.
export async function openStudio(source, writePin, change, save, signal, toHash) {
  const api=window.feynjs;
  if (signal.aborted) return;
  // Keep separators and untouched source blocks byte-for-byte on apply.
  const chunks = source.split(/(^---[^\n]*(?:\n|$))/m);
  const panels = chunks.flatMap((text, i) => i%2 || !text.trim() ? [] : [{
    sourceIndex:i, name:chunks[i-1]?.slice(3).trim(), graph:api.fromDSL(text), history:[],
  }]);
  if (!panels.length || panels.length>128) throw Error("Expected 1 to 128 panels.");
  panels.forEach((p,i) => { p.id = panels.length===1 ? "figure" : "panel"+(i+1); });
  let predict;
  if (panels.some(p => /^(gnn|voronoi|voronoi-particles)$/.test(p.graph.directives.layout)))
    predict = (await import("./feynjs-experimental.mjs")).predict;
  if (signal.aborted) return;
  const win = document.createElement("dialog");
  win.className = "contract-studio";
  win.setAttribute("aria-label", "Contract Studio");
  win.innerHTML = `
    <header><strong>Contract Studio</strong><small>Preview</small>
      <button data-share>Share</button><a data-link hidden>Open shared draft</a><button data-close aria-label="Close Studio">Close</button></header>
    <div class="cs-tools">
      <label data-switch>Panel <select data-panel-id></select></label>
      <label>Theme <select data-theme><option>paper</option><option>mono</option><option>night</option></select></label>
      <label>Cells per unit <select data-cells><option>5</option><option selected>10</option><option>20</option></select></label>
      <label><input type="checkbox" data-grid checked> Grid</label>
      <label><input type="checkbox" data-hold checked> Hold others</label>
      <button data-fit title="Fit the whole diagram to the editor">Fit view</button>
      <button data-snap>Snap layout</button><button data-undo disabled>Undo</button>
    </div>
    <div class="cs-stage"><canvas tabindex="0" aria-label="Diagram. Drag a point or move it with arrow keys."></canvas>
      <span class="cs-target" hidden></span></div>
    <div class="cs-tools">
      <label>Point <select data-id></select></label>
      <label>X <input data-x type="number" step="any"></label>
      <label>Y <input data-y type="number" step="any"></label>
      <button data-move>Move</button><button data-apply disabled>Apply to source</button>
    </div>
    <output role="status"></output>
    <footer><details><summary>Inspect</summary><pre></pre></details>
      <button data-file="svg">SVG</button><button data-file="pdf">PDF</button>
      <button data-file="png">PNG</button><button data-file="tex">TikZ</button><button data-file="json">Scene</button></footer>`;
  const $ = s => win.querySelector(s), canvas = $("canvas"), status = $("output"), select = $("[data-id]");
  const panelSelect = $("[data-panel-id]");
  panels.forEach((p,i) => panelSelect.add(new Option(p.name || "Panel "+(i+1), String(i))));
  $("[data-switch]").hidden = panels.length===1;
  let active=panels[0];
  const cells = () => Number($("[data-cells]").value);
  const theme = () => api.themes[$("[data-theme]").value];
  const stage=canvas.parentElement, marker=$(".cs-target");
  let pic, drag, revision = 0, scale, frame, hit;
  const render = (panel,graph,layout) => api.picture(graph, {
    layout, predict, caption:panel.name, theme:theme(), settings:{pitch:50,panel:panel.id},
  });
  const point = () => pic.layout.points.find(p => p.id === select.value)?.at;
  const fail = e => { status.textContent = e.message || String(e); };
  // The editor owns its camera. The Scene frame is a tight export crop and
  // may change on every edit, even when all but one point stay put.
  function fit() {
    const {x,y,width,height}=pic.scene.frame, pad=pic.problem.pitch;
    active.view={x:x+width/2,y:y+height/2,
      zoom:Math.min(3.5,stage.clientWidth/(width+pad),stage.clientHeight/(height+pad))};
  }
  function paint() {
    if (!win.open||!stage.clientWidth||!stage.clientHeight) return;
    if (!active.view) fit();
    const {x,y,zoom}=active.view, width=stage.clientWidth/zoom, height=stage.clientHeight/zoom;
    frame={x:x-width/2,y:y-height/2,width,height};
    const f=frame, ctx=canvas.getContext("2d");
    scale=zoom*Math.min(3, Math.max(2,window.devicePixelRatio),3600/Math.max(stage.clientWidth,stage.clientHeight));
    const result = api.paintCanvas({...pic.scene,frame}, ctx, {scale});
    if (result.kind === "error") throw result;
    const step = scale * pic.problem.pitch / cells();
    stage.style.background = theme().id === "night" ? "#112234" : "#ffffff";
    if ($("[data-grid]").checked && step > 1) {
      ctx.save(); ctx.globalCompositeOperation = "destination-over";
      const grid = (length, origin, vertical) => {
        for (let i = Math.ceil(-origin / step); i <= (length - origin) / step; i++) {
          ctx.strokeStyle = i % 5 ? "#809ab43d" : "#6983a375";
          ctx.lineWidth = i % 5 ? 1 : 2;
          const d = origin + step * i;
          ctx.beginPath(); ctx.moveTo(vertical ? d : 0, vertical ? 0 : d);
          ctx.lineTo(vertical ? d : canvas.width, vertical ? canvas.height : d); ctx.stroke();
        }
      };
      grid(canvas.width, -f.x * scale, true); grid(canvas.height, (f.y + f.height) * scale, false);
      ctx.restore();
    }
    const crop=pic.scene.frame;
    const clipped=crop.x<f.x||crop.y<f.y||crop.x+crop.width>f.x+width||crop.y+crop.height>f.y+height;
    $("[data-fit]").classList.toggle("cs-clipped",clipped);
    status.textContent = pic.scene.nodes.length + " parts · " + api.crossings(pic.layout).length + " crossings" +
      pic.diagnostics.map(d => " · " + d.owner + " " + d.code).join("") +
      (clipped?" · Diagram extends outside the grid. Use Fit view.":"");
    const p = point();
    if (!p) return;
    for (const k of ["x", "y"]) $("[data-" + k + "]").value = +(p[k] / pic.problem.pitch).toFixed(9);
    ctx.beginPath(); ctx.arc((p.x-f.x)*scale, (f.y+f.height-p.y)*scale, 4*scale, 0, Math.PI*2);
    ctx.strokeStyle = "#168ad1"; ctx.lineWidth = 1.2*scale; ctx.stroke();
  }
  async function draw(next, layout, commit, target=active) {
    const seq = ++revision;
    const result = await render(target,next,layout);
    if (seq !== revision || signal.aborted) return;
    const index = api.hitIndex(result.scene);
    if (!pic||target!==active) {
      select.replaceChildren();
      for (const v of next.vertices) select.add(new Option(v.name,v.id));
      drag=null;
    }
    commit?.(); pic = result; hit = index; active=target;
    canvas.setAttribute("aria-label",api.describeGraph(result.graph).title);
    $("[data-link]").hidden=true;
    active.graph=next; active.layout=pic.layout;
    const history=active.history;
    $("[data-undo]").disabled = !history.length;
    $("[data-apply]").disabled = !panels.some(p=>p.history.length);
    $("pre").textContent = JSON.stringify({patches:history, layout:pic.layout, calls:pic.job.calls}, null, 2);
    paint();
  }
  function apply(patches) {
    return draw(api.edit(pic.graph,active.id,patches),null,()=>active.history.push(patches)).catch(fail);
  }
  function move(at, snap) {
    return apply(api.movement(pic, select.value, at, $("[data-hold]").checked, snap ? cells() : undefined));
  }
  function cursor(e) {
    const r = canvas.getBoundingClientRect(), f = frame;
    return {x:f.x+(e.clientX-r.left)*canvas.width/r.width/scale,
      y:f.y+f.height-(e.clientY-r.top)*canvas.height/r.height/scale};
  }
  canvas.onpointerdown = e => {
    if (drag||!e.isPrimary||e.button!==0) return;
    const p = cursor(e), near = pic.layout.points.map(v=>({id:v.id,d:Math.hypot(v.at.x-p.x,v.at.y-p.y)})).sort((a,b)=>a.d-b.d)[0];
    if (!near || near.d > 7) {
      const owner = hit(p,2)[0];
      if (owner) status.textContent = [owner.panel,owner.owner,owner.rid,owner.part].join(" / ");
      return;
    }
    select.value = near.id; drag = {...p,id:e.pointerId}; canvas.setPointerCapture(e.pointerId); paint();
  };
  function cancelDrag() {
    const id=drag?.id;
    drag=null;
    marker.hidden=true;
    if (id!==undefined&&canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }
  canvas.onpointermove = e => {
    if (drag?.id!==e.pointerId) return;
    const p=cursor(e),step=pic.problem.pitch/cells();
    const snap=v=>$("[data-grid]").checked?Math.round(v/step)*step:v;
    marker.style.left=(snap(p.x)-frame.x)*scale/canvas.width*100+"%";
    marker.style.top=(frame.y+frame.height-snap(p.y))*scale/canvas.height*100+"%";
    marker.hidden=false;
  };
  canvas.onpointerup = e => {
    if (drag?.id!==e.pointerId) return;
    const p=cursor(e),distance=Math.hypot(p.x-drag.x,p.y-drag.y);
    cancelDrag();
    if (distance>0.5) move(p,$("[data-grid]").checked);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = e => {
    if (drag?.id===e.pointerId) cancelDrag();
  };
  win.oncancel = e => { if (drag) {e.preventDefault();cancelDrag();} };
  canvas.onkeydown = e => {
    const dir = {ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
    if (!dir || !point()) return;
    e.preventDefault(); e.stopPropagation();
    const d = pic.problem.pitch / cells() * (e.shiftKey ? 5 : 1);
    move({x:point().x+dir[0]*d,y:point().y+dir[1]*d},false);
  };
  panelSelect.onchange = async () => {
    cancelDrag();
    const target=panels[Number(panelSelect.value)];
    panelSelect.disabled=true;
    try { await draw(target.graph,target.layout,null,target); }
    catch(e) { fail(e); }
    finally { panelSelect.value=String(panels.indexOf(active));panelSelect.disabled=false; }
  };
  select.onchange = $("[data-grid]").onchange = $("[data-cells]").onchange = paint;
  $("[data-fit]").onclick = () => {cancelDrag();fit();paint();};
  $("[data-theme]").onchange = () => draw(pic.graph,pic.layout).catch(fail);
  $("[data-move]").onclick = () => {
    const x=$("[data-x]").valueAsNumber,y=$("[data-y]").valueAsNumber;
    if (!Number.isFinite(x+y)) return fail(Error("Enter finite coordinates."));
    move({x:x*pic.problem.pitch,y:y*pic.problem.pitch},false);
  };
  $("[data-snap]").onclick = () => {
    const snapped = api.solve({...pic.problem,options:{...pic.problem.options,grid:{kind:"engineering",cells:cells()}}});
    if (snapped.status==="error") return fail(snapped);
    const draft = {...pic,layout:snapped};
    apply(api.movement(draft,select.value,snapped.points.find(p=>p.id===select.value).at,true));
  };
  $("[data-undo]").onclick = () => draw(api.edit(pic.graph,active.id,active.history.at(-1),true),null,()=>active.history.pop()).catch(fail);
  function editedSource() {
    const updated=chunks.slice();
    for (const {graph,sourceIndex:i,history} of panels) if (history.length) {
      let text=updated[i];
      for (const v of graph.vertices) if (v.fixed) text=writePin(text,v.name,v.fixed.x,v.fixed.y);
      if (i+1<updated.length&&!text.endsWith("\n")) text+="\n";
      const reopened=api.fromDSL(text);
      if (!graph.vertices.every(v=>!v.fixed||reopened.vertices.some(w=>w.id===v.id&&w.fixed?.x===v.fixed.x&&w.fixed?.y===v.fixed.y)))
        throw Error("This source cannot represent the edited pins.");
      updated[i]=text;
    }
    return updated.join("");
  }
  $("[data-share]").onclick = async () => {
    try {
      const a=$("[data-link]");
      a.href=location.href.split("#")[0]+toHash(editedSource())+"&studio=1";
      a.hidden=false;
      try { await navigator.clipboard.writeText(a.href); status.textContent="Copied Studio link."; }
      catch { status.textContent="Copy the shared draft link."; }
    } catch(e) {fail(e);}
  };
  $("[data-apply]").onclick = () => {
    try {
      change(editedSource(),"Applied Studio coordinates."); win.close();
    } catch(e) { fail(e); }
  };
  win.querySelectorAll("[data-file]").forEach(b=>b.onclick=async()=>{
    try {
      const ext=b.dataset.file, scenes=[];
      for (const p of panels) scenes.push(p===active?pic.scene:(await render(p,p.graph,p.layout)).scene);
      const s=scenes.length===1?scenes[0]:api.page(scenes).scene;
      const data=ext==="pdf"?api.writePDF(s):ext==="svg"?api.writeSVG(s,{title:panels.map(p=>api.describeGraph(p.graph).title).join(" / ")}):ext==="png"?await api.png(s,{scale:4}):
        ext==="tex"?api.writeTikZ(s):JSON.stringify(s);
      if (data.kind==="error") throw data;
      save(data instanceof Blob?data:new Blob([data]),"diagram."+ext);
    } catch(e) { fail(e); }
  });
  $("[data-close]").onclick = () => win.close();
  const close = () => win.close();
  const resize = new ResizeObserver(()=>{ cancelDrag(); paint(); });
  win.onclose = () => { resize.disconnect(); signal.removeEventListener("abort",close); win.remove(); };
  await draw(active.graph);
  if (signal.aborted) return;
  signal.addEventListener("abort",close,{once:true});
  document.body.append(win); win.showModal(); paint(); resize.observe(stage);
}
