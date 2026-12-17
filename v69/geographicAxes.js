import {niceStep,wrapLongitude} from './navigation.js';
const NS='http://www.w3.org/2000/svg';
function element(name,attrs,text) {
    const node=document.createElementNS(NS,name);
    for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    if(text!==undefined) node.textContent=text;
    return node;
}
function label(value,step,longitude) {
    if(longitude) value=wrapLongitude(value);
    const digits=Math.max(0,Math.ceil(-Math.log10(step))+1);
    const n=Number(Math.abs(value).toFixed(digits));
    return `${n}°${n===0 || (longitude&&n===180)?'':longitude?(value<0?'W':'E'):(value<0?'S':'N')}`;
}
export function updateAxes({navigation,canvas,svg,axes,graticule,setGrid}) {
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return;
    svg.setAttribute('viewBox',`0 0 ${w} ${h}`); svg.replaceChildren();
    const v=navigation.view(), d=navigation.domain;
    const left=v.x-v.w,right=v.x+v.w,bottom=v.y-v.h,top=v.y+v.h;
    const x0=navigation.periodic?left:Math.max(left,d[0]),x1=navigation.periodic?right:Math.min(right,d[1]);
    const y0=Math.max(bottom,d[2]),y1=Math.min(top,d[3]);
    const sx=niceStep(2*v.w,w*0.75),sy=niceStep(2*v.h,h);
    const px=x=>(x-left)/(2*v.w)*w,py=y=>(top-y)/(2*v.h)*h;
    const lines=[];
    function ticks(lo,hi,step,fn){for(let i=Math.ceil(lo/step-1e-9);i<=Math.floor(hi/step+1e-9);i++)fn(i*step);}
    ticks(x0,x1,sx,x=>{
        if(graticule) lines.push([x,y0,x,y1]);
        const p=px(x), b=Math.min(h-3,py(y0));
        if(axes&&p>=38&&p<=w-38) {
            svg.append(element('line',{x1:p,x2:p,y1:b-8,y2:b,stroke:'white'}));
            svg.append(element('text',{x:p,y:b-12,'text-anchor':'middle'},label(x,sx,true)));
        }
    });
    ticks(y0,y1,sy,y=>{
        if(graticule) lines.push([x0,y,x1,y]);
        const p=py(y),a=Math.max(3,px(x0));
        if(axes&&p>=16&&p<=h-32){
            svg.append(element('line',{x1:a,x2:a+8,y1:p,y2:p,stroke:'white'}));
            svg.append(element('text',{x:a+12,y:p+5},label(y,sy,false)));
        }
    });
    setGrid(lines);
}
