// Project contract points back onto parsed vertices for geometric assertions.
import {fromDiagram} from "../src/semantics/index.ts";
import {stockPicture} from "../src/page.ts";
import type {Diagram} from "../src/model.ts";
export function layoutDiagram(d:Diagram,_theme?:unknown) {
  const {layout,problem}=stockPicture(fromDiagram(d));
  for(const {id,at} of layout.points) {
    const v=d.vertices.get(id)!;
    v.x=at.x/problem.pitch;
    v.y=at.y/problem.pitch;
  }
}
