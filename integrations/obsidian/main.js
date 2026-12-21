import { Plugin } from "obsidian";
import { documentView, writeSVG, themes } from "../../src/studio/index.ts";
export default class StudioPlugin extends Plugin {
  onload() {
    let count=0;
    const draw=async(source,el)=>{
      try {
        const theme=document.body.classList.contains("theme-dark")?themes.night:themes.paper;
        const doc=await documentView(source,{theme});
        const svg=writeSVG(doc.scene,{prefix:"obs"+(++count),title:source.slice(0,500)});
        if (typeof svg!=="string") throw svg;
        el.addClass("feynjs-obsidian");
        el.innerHTML=svg;
      } catch (error) {
        el.createEl("pre",{cls:"feynjs-error",text:String(error.message??error)});
      }
    };
    for (const lang of ["feynman","feynjs"]) this.registerMarkdownCodeBlockProcessor(lang,draw);
  }
}
