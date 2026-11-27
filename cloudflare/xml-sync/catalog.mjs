const calendarDay=/^\d{4}-\d{2}-\d{2}$/;
const maxDays=92;
export const catalogPageSize=32;

export function isCalendarDay(value){
 if(typeof value!=='string'||!calendarDay.test(value))return false;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
}

export function parseCatalogQuery(params){
 const from=params.get('from'),to=params.get('to'),after=params.get('after');
 if(!isCalendarDay(from)||!isCalendarDay(to)||from>to||Date.parse(to)-Date.parse(from)>=maxDays*86_400_000)
  return null;
 if(after===null)return {from,to,day:from,seq:0,scope:null};
 const parts=/^(\d{4}-\d{2}-\d{2})\.([1-9]\d{0,15})\.([a-f0-9]{64})$/.exec(after);
 if(!parts||!isCalendarDay(parts[1])||parts[1]<from||parts[1]>to||!Number.isSafeInteger(Number(parts[2])))
  return null;
 return {from,to,day:parts[1],seq:Number(parts[2]),scope:parts[3]};
}

export async function readCatalogPage(index,vaultId,mst,{to,day,seq},scope){
 // Limit the indexed scan before checking revision freshness and R2 registry state.
 // A page with only historical revisions can be empty and still have a continuation.
 // Separate seeks let SQLite skip earlier sequences even when many invoices share one day.
 const {results}=await index.prepare(`
  WITH current_day AS MATERIALIZED (
   SELECT seq,identity,revision,sha256,issue_day
   FROM revisions INDEXED BY vault_issue_dates
   WHERE vault_id=? AND mst=? AND issue_day IS NOT NULL AND issue_day=? AND seq>?
   ORDER BY seq LIMIT ?
  ), later_days AS MATERIALIZED (
   SELECT seq,identity,revision,sha256,issue_day
   FROM revisions INDEXED BY vault_issue_dates
   WHERE vault_id=? AND mst=? AND issue_day IS NOT NULL AND issue_day>? AND issue_day<=?
   ORDER BY issue_day,seq LIMIT (?-(SELECT COUNT(*) FROM current_day))
  ), candidates AS (
   SELECT * FROM current_day UNION ALL SELECT * FROM later_days
  )
  SELECT c.seq,c.identity,c.revision,c.sha256,c.issue_day AS issueDay,
   EXISTS(SELECT 1 FROM objects o WHERE o.vault_id=? AND o.mst=? AND o.sha256=c.sha256 AND o.state='ready')
   AND NOT EXISTS(SELECT 1 FROM revisions n WHERE n.vault_id=? AND n.mst=? AND n.identity=c.identity
                  AND n.revision>c.revision) AS current
  FROM candidates c ORDER BY c.issue_day,c.seq
 `).bind(vaultId,mst,day,seq,catalogPageSize+1,vaultId,mst,day,to,catalogPageSize+1,
  vaultId,mst,vaultId,mst).all();
 const page=results.slice(0,catalogPageSize);
 const more=results.length>catalogPageSize;
 const last=page.at(-1);
 return {
  items:page.filter(item=>item.current).map(({seq,identity,revision,sha256,issueDay})=>
   ({seq,identity,revision,sha256,issueDay})),
  next:more?last.issueDay+'.'+last.seq+'.'+scope:null,
  more,coverage:'unknown',
 };
}
