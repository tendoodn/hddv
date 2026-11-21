/* Retired AutoTax /user route. Block legacy entry points at Cloudflare Pages. */
export function onRequest(){
 return new Response('404 - Trang /user da duoc go bo. Su dung / va /lite/.',{status:404,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex,nofollow'}});
}
