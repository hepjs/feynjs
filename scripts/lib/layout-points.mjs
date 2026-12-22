// A diagram's layout as the position of every point (panel by panel, in line lengths), the form
// the approved layouts are kept in. Positions, not SVG, so restyling leaves them alone.
import {stockDocument} from "../../src/page.ts";

export function layoutPoints(source) {
  const points = {};
  stockDocument(source).panels.forEach((panel,k)=>{
    if (!panel.layout) return;
    const unit=panel.problem.pitch;
    for (const {id,at} of panel.layout.points)
      points[k+":"+id]=[at.x,at.y].map(v=>Math.round(v/unit*1000)/1000);
  });
  return points;
}
