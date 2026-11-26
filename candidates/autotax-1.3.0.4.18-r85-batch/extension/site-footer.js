/* AutoTax Add-on footer compatibility shim.
 * The public Admin/Supabase footer belongs to Web/Lite/PWA only.
 * Side Panel keeps its native footer and must not fetch/render the public footer.
 */
(()=>{'use strict';
 if(!window.AutoTaxSiteFooter)window.AutoTaxSiteFooter=Object.freeze({refresh(){}});
})();
