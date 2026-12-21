import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import './BuilderCanvasNode.css'

type BuilderNode={id:string;type:string;parentId:string|null;position:number;props:Record<string,unknown>}
const containers=new Set(['container','card','list','navbar','tabs','dialog','form','scroll'])

export function BuilderCanvasNode({node,nodes,selected,onSelect,onMove,onAdd,onResize}:{node:BuilderNode;nodes:BuilderNode[];selected:string;onSelect:(id:string)=>void;onMove:(id:string,parentId:string)=>void;onAdd:(type:string,parentId:string)=>void;onResize:(id:string,width:number,height:number)=>void}){
 const children=nodes.filter(item=>item.parentId===node.id).sort((a,b)=>a.position-b.position)
 const [size,setSize]=useState<{width:number;height:number}|null>(null)
 const origin=useRef<{x:number;y:number;width:number;height:number;pointerId:number}|null>(null)
 const resizeStart=(event:PointerEvent<HTMLButtonElement>)=>{event.preventDefault();event.stopPropagation();const box=event.currentTarget.parentElement!.getBoundingClientRect();origin.current={x:event.clientX,y:event.clientY,width:Number(node.props.width)||box.width,height:Number(node.props.height)||Math.max(box.height,48),pointerId:event.pointerId};event.currentTarget.setPointerCapture(event.pointerId);setSize({width:origin.current.width,height:origin.current.height})}
 const resizeMove=(event:PointerEvent<HTMLButtonElement>)=>{if(!origin.current||origin.current.pointerId!==event.pointerId)return;setSize({width:Math.max(48,Math.round(origin.current.width+event.clientX-origin.current.x)),height:Math.max(40,Math.round(origin.current.height+event.clientY-origin.current.y))})}
 const resizeEnd=(event:PointerEvent<HTMLButtonElement>)=>{if(!origin.current||origin.current.pointerId!==event.pointerId)return;const final=size||{width:origin.current.width,height:origin.current.height};onResize(node.id,final.width,final.height);origin.current=null;setSize(null)}
 const renderChildren=():ReactNode=>children.map(child=><BuilderCanvasNode key={child.id} node={child} nodes={nodes} selected={selected} onSelect={onSelect} onMove={onMove} onAdd={onAdd} onResize={onResize}/> )
 return <article draggable onDragStart={event=>event.dataTransfer.setData('application/nova-node',node.id)} onDragOver={event=>{if(containers.has(node.type))event.preventDefault()}} onDrop={event=>{if(!containers.has(node.type))return;event.preventDefault();event.stopPropagation();const type=event.dataTransfer.getData('application/nova-component'),id=event.dataTransfer.getData('application/nova-node');if(type)onAdd(type,node.id);else if(id)onMove(id,node.id)}} className={`canvas-node ${selected===node.id?'selected':''} ${containers.has(node.type)?'canvas-node-group':''}`} style={{background:String(node.props.background||'transparent'),color:String(node.props.color||'#252632'),borderRadius:Number(node.props.radius)||0,padding:Number(node.props.padding)||8,margin:Number(node.props.margin)||8,fontSize:Number(node.props.fontSize)||15,width:size?.width||Number(node.props.width)||'auto',height:size?.height||Number(node.props.height)||'auto',textAlign:(node.props.align as 'left'|'center'|'right')||'left'}} onClick={event=>{event.stopPropagation();onSelect(node.id)}}>
  <span className="node-type">{node.type}</span><span className="canvas-node-label">{String(node.props.label||node.props.text||node.props.placeholder||node.type)}</span>
  {children.length>0&&<div className="canvas-node-children">{renderChildren()}</div>}
  {containers.has(node.type)&&children.length===0&&<span className="canvas-drop-hint">Drop a component inside</span>}
  <button className="canvas-resize-handle" title="Resize component" aria-label={`Resize ${node.type}`} onPointerDown={resizeStart} onPointerMove={resizeMove} onPointerUp={resizeEnd} onPointerCancel={resizeEnd}/>
 </article>
}
