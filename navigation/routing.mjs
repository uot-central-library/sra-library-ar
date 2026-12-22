/* Campus routing core. No production map changes. ES module. */
export function validateGraph(graph) {
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) throw Error("Invalid graph");
  const nodes = new Map();
  for (const n of graph.nodes) {
    if (!n.id || !Number.isFinite(n.x) || !Number.isFinite(n.y) || nodes.has(n.id)) throw Error("Invalid/duplicate node");
    nodes.set(n.id,n);
  }
  for (const e of graph.edges) {
    if (!nodes.has(e.from) || !nodes.has(e.to) || e.from===e.to) throw Error("Invalid edge endpoints");
    if (e.distance != null && (!Number.isFinite(e.distance) || e.distance<=0)) throw Error("Invalid distance");
  }
  return nodes;
}
export function shortestPath(graph, from, to, options={}) {
  const nodes=validateGraph(graph);
  if (!nodes.has(from)||!nodes.has(to)) return {status:"unknown-endpoint",path:[]};
  const accessible=Boolean(options.accessible);
  const adj=new Map([...nodes.keys()].map(k=>[k,[]]));
  for(const e of graph.edges) {
    if(e.closed || (accessible && e.accessible===false)) continue;
    const a=nodes.get(e.from),b=nodes.get(e.to);
    const cost=e.distance??Math.hypot(a.x-b.x,a.y-b.y);
    if (!(cost>0)) continue;
    adj.get(e.from).push({id:e.to,cost});
    if(!e.oneWay) adj.get(e.to).push({id:e.from,cost});
  }
  const dist=new Map([[from,0]]),prev=new Map(),pending=new Set(nodes.keys());
  while(pending.size) {
    let u=null,best=Infinity;
    for(const id of pending) if((dist.get(id)??Infinity)<best){best=dist.get(id);u=id;}
    if(u===null) break;
    pending.delete(u);
    if(u===to) break;
    for(const e of adj.get(u)) {
      if(!pending.has(e.id)) continue;
      const next=best+e.cost;
      if(next<(dist.get(e.id)??Infinity)){dist.set(e.id,next);prev.set(e.id,u);}
    }
  }
  if(!dist.has(to)) return {status:"unreachable",path:[]};
  const path=[];for(let u=to;u!==undefined;u=prev.get(u))path.unshift(u);
  return {status:"ok",path,distance:dist.get(to),coordinates:path.map(id=>[nodes.get(id).x,nodes.get(id).y])};
}
export function resolveDestination(graph,query) {
  const q=String(query??"").trim().toLocaleLowerCase();
  if(!q) return [];
  return graph.nodes.filter(n=>[n.id,n.nameAr,n.nameEn,...(n.aliases??[])].some(s=>String(s??"").toLocaleLowerCase().includes(q)));
}
