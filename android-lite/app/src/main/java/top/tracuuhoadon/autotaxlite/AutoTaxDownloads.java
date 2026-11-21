package top.tracuuhoadon.autotaxlite;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.ImageView;
import android.widget.ScrollView;
import android.widget.Toast;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/** File export bridge shared by the Full and Lite APKs.
 * WebView blob: URLs cannot be passed to Android DownloadManager. The trusted
 * top-level AutoTax page sends bounded base64 chunks to an app-cache spool.
 * Completed files go to a user-selected SAF folder, or public Pictures/Downloads.
 * Android WebView's own cookies/IndexedDB remain private to each APK.
 */
public final class AutoTaxDownloads {
    public static final int PICK_FOLDER = 1028, SAVE_LEGACY = 1029;
    private static final String PREFS = "autotax_android_downloads_v124";
    private static final String FOLDER = "folder_uri";
    private static final long MAX_BYTES = 128L * 1024L * 1024L;
    private static final int MAX_CHUNK_BASE64 = 350000;
    private static final String LOCAL_EXPORTS = "AutoTaxDownloads"; // filesDir survives reboots and Web cache eviction
    private final Activity activity;
    private final WebView web;
    private final SharedPreferences preferences;
    private final String nonce = UUID.randomUUID().toString();
    private final String bundledBridge;
    private final Map<String, Spool> spools = new ConcurrentHashMap<>();
    private final AtomicLong counter = new AtomicLong();
    private final ArrayDeque<Spool> legacySaves = new ArrayDeque<>();
    private volatile boolean trustedPage = false;
    private boolean legacyPromptOpen = false;

    private static final class Spool {
        final File file;
        final String id, name, mime;
        FileOutputStream output;
        long bytes;
        Spool(String id, File file, String name, String mime) throws Exception {
            this.id=id;this.file=file; this.name=name; this.mime=mime;
            this.output=new FileOutputStream(file);
        }
        synchronized void close() throws Exception {
            if(output!=null){output.close();output=null;}
        }
        synchronized void delete() {
            try{if(output!=null)output.close();}catch(Exception ignored){}
            output=null;
            file.delete();
        }
    }

    public AutoTaxDownloads(Activity activity, WebView web) {
        this.activity=activity;this.web=web;
        preferences=activity.getSharedPreferences(PREFS,Context.MODE_PRIVATE);
        bundledBridge=readBundledBridge(activity);
    }
    private boolean trusted(String url) {
        try {
            Uri uri=Uri.parse(url);
            return "https".equalsIgnoreCase(uri.getScheme()) &&
                "tracuuhoadon.top".equalsIgnoreCase(uri.getHost());
        }catch(Exception ignored){return false;}
    }
    public void setMainFrameUrl(String url){trustedPage=trusted(url);}
    private boolean authorized(String token){return trustedPage&&nonce.equals(token);}
    /** Read the app-bundled bridge from APK assets, not from a remote Web script. */
    private static String readBundledBridge(Activity activity){
        try(InputStream input=activity.getAssets().open("apk-download-bridge.js");
            ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] bytes=new byte[8192];int n;int total=0;
            while((n=input.read(bytes))!=-1){
                total+=n;
                if(total>65536)throw new IllegalStateException("Native bridge is too large.");
                out.write(bytes,0,n);
            }
            return new String(out.toByteArray(),StandardCharsets.UTF_8);
        }catch(Exception error){
            android.util.Log.e("AutoTaxDownloads","Missing APK-native download bridge",error);
            return "";
        }
    }
    public String installScript(){
        if(bundledBridge.isEmpty())return "";
        return "(function(){if(!window.AutoTaxAndroid||window.__AutoTaxNativeScriptAttached)return;"
            +"window.__AutoTaxNativeToken='"+nonce+"';"
            +"window.__AutoTaxNativeScriptAttached=true;"
            +"window.__AUTOTAX_STORAGE_SCOPE='app';})();\n"+bundledBridge;
    }
    private String safeName(String name){
        String value=name==null?"":name.replace('\\','/').replaceAll("[\\x00-\\x1f]","_");
        int slash=value.lastIndexOf('/');
        if(slash>=0)value=value.substring(slash+1);
        value=value.replaceAll("[<>:\"|?*]","_").trim();
        if(value.equals(".")||value.equals("..")||value.isEmpty())value="AutoTax_export";
        return value.length()>150?value.substring(value.length()-150):value;
    }
    private String safeMime(String mime){
        String value=mime==null?"":mime.split(";",2)[0].trim().toLowerCase(java.util.Locale.ROOT);
        return value.matches("[a-z0-9+.-]+/[a-z0-9+.-]+")?value:"application/octet-stream";
    }
    private void show(String message){
        activity.runOnUiThread(()->Toast.makeText(activity,message,Toast.LENGTH_LONG).show());
    }
    public final class Js {
        @JavascriptInterface public String beginFile(String token,String fileName,String mime) {
            if(!authorized(token))return "";
            try{
                String id=Long.toString(counter.incrementAndGet(),36);
                File file=File.createTempFile("autotax_",".partial",activity.getCacheDir());
                spools.put(id,new Spool(id,file,safeName(fileName),inferredMime(safeName(fileName),mime)));
                return id;
            }catch(Exception error){show("Không tạo được tệp tạm AutoTax.");return "";}
        }
        @JavascriptInterface public boolean appendChunk(String token,String id,String b64){
            if(!authorized(token)||b64==null||b64.length()>MAX_CHUNK_BASE64)return false;
            Spool spool=spools.get(id);if(spool==null)return false;
            try{
                byte[] chunk=Base64.decode(b64,Base64.NO_WRAP);
                synchronized(spool){
                    if(spool.output==null||spool.bytes+chunk.length>MAX_BYTES)throw new IllegalStateException("Tệp vượt giới hạn 128 MB.");
                    spool.output.write(chunk);spool.bytes+=chunk.length;
                }
                return true;
            }catch(Exception error){
                if(spools.remove(id,spool))spool.delete();
                show("Không ghi được dữ liệu file AutoTax.");
                return false;
            }
        }
        @JavascriptInterface public boolean finishFile(String token,String id){
            if(!authorized(token))return false;
            Spool spool=spools.remove(id);if(spool==null)return false;
            try{spool.close();}catch(Exception error){spool.delete();return false;}
            if(spool.bytes==0){spool.delete();return false;}
            new Thread(()->saveSpool(spool),"AutoTax-FileExport").start();
            return true;
        }
        @JavascriptInterface public boolean downloadHttps(String token,String address,String filename,String mime,String userAgent){
            if(!authorized(token))return false;
            return handleHttpDownload(address,userAgent,null,mime,-1,filename);
        }
        @JavascriptInterface public void abortFile(String token,String id){
            if(!authorized(token))return;
            Spool spool=spools.remove(id);if(spool!=null)spool.delete();
        }
        @JavascriptInterface public void chooseFolder(String token){
            if(!authorized(token))return;
            activity.runOnUiThread(()->{
                try{
                    Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION|
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION|Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                    activity.startActivityForResult(i,PICK_FOLDER);
                }catch(Exception error){
                    show("Thiết bị không hỗ trợ chọn thư mục.");
                    web.evaluateJavascript("window.dispatchEvent(new Event('autotax-apk-folder-cancelled'))",null);
                }
            });
        }
        @JavascriptInterface public String folderName(String token){
            if(!authorized(token))return "";
            String saved=preferences.getString(FOLDER,"");
            if(saved.isEmpty())return "Downloads/AutoTax";
            try{
                String id=DocumentsContract.getTreeDocumentId(Uri.parse(saved));
                int colon=id.indexOf(':');if(colon>=0)id=id.substring(colon+1);
                int slash=id.lastIndexOf('/');if(slash>=0)id=id.substring(slash+1);
                return id.isEmpty()?"Thư mục đã chọn":id;
            }catch(Exception ignored){return "Thư mục đã chọn";}
        }
    }
    public Object jsBridge(){return new Js();}
    public void onActivityResult(int request,int result,Intent data){
        if(request==PICK_FOLDER){
            if(result!=Activity.RESULT_OK||data==null||data.getData()==null){
                web.evaluateJavascript("window.dispatchEvent(new Event('autotax-apk-folder-cancelled'))",null);
                return;
            }
            Uri uri=data.getData();
            try{
                activity.getContentResolver().takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                preferences.edit().putString(FOLDER,uri.toString()).apply();
                show("Đã đổi thư mục lưu AutoTax.");
                web.evaluateJavascript("window.dispatchEvent(new Event('autotax-apk-folder-changed'))",null);
            }catch(Exception error){
                show("Không lưu được quyền truy cập thư mục: "+error.getMessage());
                web.evaluateJavascript("window.dispatchEvent(new Event('autotax-apk-folder-cancelled'))",null);
            }
            return;
        }
        if(request==SAVE_LEGACY){
            Spool spool;
            synchronized(legacySaves){spool=legacySaves.pollFirst();legacyPromptOpen=false;}
            if(spool!=null){
                boolean exported=false;
                try{
                    if(result==Activity.RESULT_OK&&data!=null&&data.getData()!=null){
                        copyInto(spool.file,activity.getContentResolver().openOutputStream(data.getData(),"w"));
                        exported=true;
                        show("Đã lưu file vào thư mục bạn chọn: "+spool.name);
                    }else show("Đã hủy xuất file; bản sao vẫn nằm trong kho AutoTax.");
                }catch(Exception error){show("Lưu file chưa thành công: "+error.getMessage());}
                finally{
                    completed(spool,exported,exported?"Đã xuất tệp ra thư mục được chọn.":"Chưa xuất được ra ngoài; bản sao vẫn nằm trong kho AutoTax.");
                    spool.delete();
                }
            }
            promptNextLegacy();
        }
    }
    private void promptNextLegacy(){
        activity.runOnUiThread(()->{
            Spool spool;
            synchronized(legacySaves){
                if(legacyPromptOpen||legacySaves.isEmpty())return;
                legacyPromptOpen=true;spool=legacySaves.peekFirst();
            }
            try{
                Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.setType(spool.mime);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.putExtra(Intent.EXTRA_TITLE,spool.name);
                activity.startActivityForResult(intent,SAVE_LEGACY);
            }catch(Exception error){
                synchronized(legacySaves){legacySaves.pollFirst();legacyPromptOpen=false;}
                spool.delete();show("Không mở được hộp lưu file.");promptNextLegacy();
            }
        });
    }
    private void copyInto(File file,OutputStream out)throws Exception{
        if(out==null)throw new IllegalStateException("Không mở được tệp đích");
        try(InputStream source=new FileInputStream(file);OutputStream target=out){
            byte[] buffer=new byte[65536];int n;
            while((n=source.read(buffer))!=-1)target.write(buffer,0,n);
            target.flush();
        }
    }
    private boolean intoSafFolder(Spool spool)throws Exception{
        String saved=preferences.getString(FOLDER,"");
        if(saved.isEmpty())return false;
        Uri tree=Uri.parse(saved);
        String documentId=DocumentsContract.getTreeDocumentId(tree);
        Uri parent=DocumentsContract.buildDocumentUriUsingTree(tree,documentId);
        Uri file=DocumentsContract.createDocument(activity.getContentResolver(),parent,spool.mime,spool.name);
        if(file==null)throw new IllegalStateException("Không tạo được tệp trong thư mục đã chọn.");
        try{copyInto(spool.file,activity.getContentResolver().openOutputStream(file,"w"));}
        catch(Exception error){try{DocumentsContract.deleteDocument(activity.getContentResolver(),file);}catch(Exception ignored){}throw error;}
        return true;
    }
    private void intoPublicMediaStore(Spool spool)throws Exception{
        boolean image=spool.mime.startsWith("image/");
        Uri collection=image?MediaStore.Images.Media.EXTERNAL_CONTENT_URI:MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        ContentValues fields=new ContentValues();
        fields.put(MediaStore.MediaColumns.DISPLAY_NAME,spool.name);
        fields.put(MediaStore.MediaColumns.MIME_TYPE,spool.mime);
        fields.put(MediaStore.MediaColumns.RELATIVE_PATH,
            (image?Environment.DIRECTORY_PICTURES:Environment.DIRECTORY_DOWNLOADS)+"/AutoTax");
        fields.put(MediaStore.MediaColumns.IS_PENDING,1);
        ContentResolver resolver=activity.getContentResolver();
        Uri uri=resolver.insert(collection,fields);
        if(uri==null)throw new IllegalStateException("Không tạo được tệp trên thiết bị.");
        try{
            copyInto(spool.file,resolver.openOutputStream(uri,"w"));
            fields.clear();fields.put(MediaStore.MediaColumns.IS_PENDING,0);
            resolver.update(uri,fields,null,null);
        }catch(Exception error){resolver.delete(uri,null,null);throw error;}
    }
    /** Keep an independent, persistent copy in this APK's private data directory.
     * The Web origin may be cleared or updated without deleting these exports. */
    private synchronized String archiveInApp(Spool spool) throws Exception {
        File root=new File(activity.getFilesDir(),LOCAL_EXPORTS);
        if(!root.isDirectory()&&!root.mkdirs())
            throw new IllegalStateException("Không tạo được kho tệp riêng của AutoTax.");
        String original=safeName(spool.name);
        int dot=original.lastIndexOf('.');
        String base=dot>0?original.substring(0,dot):original;
        String suffix=dot>0?original.substring(dot):"";
        File destination=new File(root,original);
        for(int n=2;destination.exists();n++){
            if(n>100000)throw new IllegalStateException("Kho tải xuống đã quá nhiều tệp trùng tên.");
            destination=new File(root,base+" ("+n+")"+suffix);
        }
        File partial=File.createTempFile("saving_",".partial",root);
        try{
            try(InputStream in=new FileInputStream(spool.file);
                FileOutputStream out=new FileOutputStream(partial)){
                byte[] buffer=new byte[65536];int n;
                while((n=in.read(buffer))!=-1)out.write(buffer,0,n);
                out.flush();out.getFD().sync();
            }
            if(!partial.renameTo(destination)){
                try(InputStream in=new FileInputStream(partial);
                    FileOutputStream out=new FileOutputStream(destination)){
                    byte[] buffer=new byte[65536];int n;
                    while((n=in.read(buffer))!=-1)out.write(buffer,0,n);
                    out.flush();out.getFD().sync();
                }
            }
            return destination.getName();
        }catch(Exception error){
            destination.delete();
            throw error;
        }finally{partial.delete();}
    }
    private void completed(Spool spool,boolean stored,String note){
        String json="{\"id\":"+JSONObject.quote(spool.id)+
            ",\"ok\":"+stored+",\"name\":"+JSONObject.quote(spool.name)+
            ",\"message\":"+JSONObject.quote(note==null?"":note)+"}";
        activity.runOnUiThread(()->{
            try{
                web.evaluateJavascript("window.dispatchEvent(new CustomEvent('autotax-native-download-result',{detail:"+json+"}))",null);
            }catch(Exception ignored){}
        });
    }
    /** Prevent an HTML/401/404 response disguised as a PDF or archive from being stored.
     * The raw PDF/ZIP is not edited, reconstructed or converted. */
    private void validateBinaryPayload(Spool spool)throws Exception{
        String lower=spool.name.toLowerCase(Locale.ROOT);
        boolean pdf=lower.endsWith(".pdf")||"application/pdf".equals(spool.mime);
        boolean zip=lower.endsWith(".zip")||"application/zip".equals(spool.mime);
        boolean xlsx=lower.endsWith(".xlsx")||
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".equals(spool.mime);
        if(!pdf&&!zip&&!xlsx)return;
        byte[] signature=new byte[5];int read=0;
        try(InputStream source=new FileInputStream(spool.file)){
            while(read<signature.length){
                int got=source.read(signature,read,signature.length-read);
                if(got<0)break;read+=got;
            }
        }
        if(pdf && (read<5||signature[0]!='%'||signature[1]!='P'||
            signature[2]!='D'||signature[3]!='F'||signature[4]!='-'))
            throw new IllegalStateException("Máy chủ trả về nội dung không phải PDF (%PDF-).");
        if((zip||xlsx)&&(read<4||signature[0]!='P'||signature[1]!='K'||
            !(signature[2]==3&&signature[3]==4)))
            throw new IllegalStateException("Tệp tải về không phải ZIP/XLSX hợp lệ.");
    }
    private void saveSpool(Spool spool){
        boolean archived=false,queuedForLegacySave=false,publicSaved=false;
        String message="";
        try{
            validateBinaryPayload(spool);
            String localName=archiveInApp(spool);
            archived=true;message="Đã lưu trong bộ nhớ AutoTax: "+localName;
            if(preferences.contains(FOLDER)){
                try{
                    if(intoSafFolder(spool)){
                        publicSaved=true;
                        message="Đã lưu file vào thư mục đã chọn: "+spool.name;
                    }
                }catch(Exception error){
                    // A revoked SAF permission never destroys the app-local copy.
                    preferences.edit().remove(FOLDER).apply();
                }
            }
            if(!publicSaved){
                if(Build.VERSION.SDK_INT>=29){
                    try{
                        intoPublicMediaStore(spool);
                        publicSaved=true;
                        message="Đã lưu vào Downloads/AutoTax hoặc Ảnh/AutoTax: "+spool.name;
                    }catch(Exception mediaError){
                        android.util.Log.w("AutoTaxDownloads","Public MediaStore export failed, requesting SAF",mediaError);
                    }
                }
                if(!publicSaved){
                    synchronized(legacySaves){legacySaves.addLast(spool);}
                    queuedForLegacySave=true;
                    promptNextLegacy();
                    message="Đã lưu bản dự phòng trong AutoTax. Hãy chọn vị trí lưu file trên thiết bị.";
                }
            }
        }catch(Exception error){
            if(archived){
                message="Đã giữ bản trong AutoTax; chưa xuất được ra thư mục ngoài: "+error.getMessage();
            }else{
                message="Không thể lưu tệp do bộ nhớ máy: "+error.getMessage();
            }
        }finally{
            if(!queuedForLegacySave)spool.delete();
            show(message);
            if(!queuedForLegacySave)completed(spool,archived||publicSaved,message);
        }
    }
    /** HTTPS downloads stay in the app instead of opening the system browser.
     * The top-frame bridge requires the per-WebView nonce. */
    public static boolean looksLikeDownloadUrl(Uri url){
        if(url==null||!"https".equalsIgnoreCase(url.getScheme()))return false;
        String segment=url.getLastPathSegment();
        if(segment==null)return false;
        return segment.toLowerCase(java.util.Locale.ROOT).matches(
            ".*\\.(?:pdf|xml|xlsx?|csv|zip|rar|7z|png|jpe?g|webp|gif|bmp|heic|avif|svg|txt|docx?|pptx?)$");
    }
    private String inferredMime(String name,String proposed){
        String type=safeMime(proposed);
        if(!"application/octet-stream".equals(type))return type;
        int dot=name.lastIndexOf('.');
        if(dot>=0){
            String ext=name.substring(dot+1).toLowerCase(java.util.Locale.ROOT);
            String guessed=android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if(guessed!=null)return safeMime(guessed);
            if("xlsx".equals(ext))return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            if("xml".equals(ext))return "application/xml";
            if("zip".equals(ext))return "application/zip";
            if("svg".equals(ext))return "image/svg+xml";
        }
        return type;
    }
    public boolean handleHttpDownload(String address,String userAgent,String disposition,
                                      String mime,long size){
        return handleHttpDownload(address,userAgent,disposition,mime,size,null);
    }
    public boolean handleHttpDownload(String address,String userAgent,String disposition,
                                      String mime,long size,String preferredName){
        if(!trustedPage||address==null)return false;
        Uri url;
        try{url=Uri.parse(address);}catch(Exception error){return false;}
        if(!"https".equalsIgnoreCase(url.getScheme())||url.getHost()==null)return false;
        if(size>MAX_BYTES){show("Tệp tải vượt giới hạn 128 MB.");return true;}
        String candidate=preferredName!=null&&!preferredName.trim().isEmpty()?
            preferredName:URLUtil.guessFileName(address,disposition,mime);
        String filename=safeName(candidate);
        String type=inferredMime(filename,mime);
        String cookie=CookieManager.getInstance().getCookie(address);
        new Thread(()->downloadIntoSaf(address,userAgent,cookie,filename,type),
            "AutoTax-HttpDownload").start();
        return true;
    }
    private void downloadIntoSaf(String address,String userAgent,String cookies,String name,String mime){
        Spool spool=null;
        try{
            String next=address;
            final String originalHost=Uri.parse(address).getHost();
            HttpURLConnection connection=null;
            long expectedLength=-1;
            for(int redirect=0;redirect<5;redirect++){
                connection=(HttpURLConnection)new URL(next).openConnection();
                connection.setConnectTimeout(15000);connection.setReadTimeout(25000);
                connection.setInstanceFollowRedirects(false);
                if(userAgent!=null)connection.setRequestProperty("User-Agent",userAgent);
                // Never forward portal cookies to an unrelated redirect host.
                String requestHost=new URL(next).getHost();
                if(cookies!=null&&originalHost!=null&&originalHost.equalsIgnoreCase(requestHost))
                    connection.setRequestProperty("Cookie",cookies);
                int code=connection.getResponseCode();
                if(code>=300&&code<400){
                    String location=connection.getHeaderField("Location");
                    if(location==null)throw new IllegalStateException("Thiếu liên kết chuyển hướng.");
                    URL redirected=new URL(new URL(next),location);
                    if(!"https".equalsIgnoreCase(redirected.getProtocol()))throw new IllegalStateException("Chỉ tải HTTPS.");
                    // The maximum redirect count and byte cap still apply.
                    next=redirected.toString();connection.disconnect();connection=null;continue;
                }
                if(code<200||code>=300)throw new IllegalStateException("Máy chủ trả lỗi "+code);
                expectedLength=connection.getContentLengthLong();
                if(expectedLength>MAX_BYTES)throw new IllegalStateException("Tệp vượt giới hạn 128 MB.");
                break;
            }
            if(connection==null)throw new IllegalStateException("Quá nhiều chuyển hướng.");
            String actualMime=inferredMime(name,connection.getContentType());
            if("application/octet-stream".equals(actualMime))actualMime=inferredMime(name,mime);
            spool=new Spool("http"+Long.toString(counter.incrementAndGet(),36),
                File.createTempFile("autotax_url_",".partial",activity.getCacheDir()),name,actualMime);
            try(InputStream in=connection.getInputStream()){
                byte[] buffer=new byte[65536];int n;
                while((n=in.read(buffer))!=-1){
                    spool.bytes+=n;
                    if(spool.bytes>MAX_BYTES)throw new IllegalStateException("Tệp vượt 128 MB.");
                    spool.output.write(buffer,0,n);
                }
            }finally{connection.disconnect();spool.close();}
            if(expectedLength>=0&&spool.bytes!=expectedLength)
                throw new IllegalStateException("Tệp tải chưa đủ dữ liệu ("+spool.bytes+"/"+expectedLength+" bytes).");
            saveSpool(spool);spool=null;
        }catch(Exception error){show("Không tải được "+name+": "+error.getMessage());}
        finally{if(spool!=null)spool.delete();}
    }
    /** Offline file shelf. Reads only APK-private files, never WebView origin storage. */
    public void showSavedDownloads(){
        activity.runOnUiThread(()->{
            File root=new File(activity.getFilesDir(),LOCAL_EXPORTS);
            File[] list=root.listFiles(File::isFile);
            if(list==null||list.length==0){
                show("Chưa có tệp nào trong bộ nhớ AutoTax.");
                return;
            }
            Arrays.sort(list,Comparator.comparingLong(File::lastModified).reversed());
            int count=Math.min(list.length,120);
            String[] labels=new String[count];
            for(int i=0;i<count;i++){
                File item=list[i];
                long kb=(item.length()+1023)/1024;
                labels[i]=item.getName()+"  ·  "+kb+" KB";
            }
            new AlertDialog.Builder(activity)
                .setTitle("Tệp AutoTax đã lưu ("+list.length+")")
                .setItems(labels,(dialog,which)->showSavedFileActions(list[which]))
                .setNegativeButton("Đóng",null).show();
        });
    }
    private void showSavedFileActions(File file){
        if(file==null||!file.isFile())return;
        final boolean previewImage=inferredMime(file.getName(),null).startsWith("image/") &&
            !file.getName().toLowerCase(Locale.ROOT).endsWith(".svg");
        final String[] options=previewImage?
            new String[]{"Xem ảnh đã lưu","Xuất lại ra Downloads/Ảnh","Xóa bản lưu trong AutoTax"}:
            new String[]{"Xuất lại ra Downloads/Ảnh","Xóa bản lưu trong AutoTax"};
        new AlertDialog.Builder(activity)
            .setTitle(file.getName())
            .setItems(options,(dialog,index)->{
                if(previewImage && index==0){showSavedImage(file);return;}
                if(index==(previewImage?1:0)){
                    new Thread(()->exportSavedFile(file),"AutoTax-ExportStored").start();
                }else{
                    new AlertDialog.Builder(activity)
                      .setTitle("Xóa tệp?")
                      .setMessage("Xóa bản lưu cục bộ trong AutoTax: "+file.getName()+
                        ". Tệp đã xuất sang Downloads hoặc Ảnh không bị ảnh hưởng.")
                      .setNegativeButton("Hủy",null)
                      .setPositiveButton("Xóa",(d,w)->{
                          if(file.delete())show("Đã xóa: "+file.getName());
                          else show("Không xóa được tệp.");
                      }).show();
                }
            })
            .setNeutralButton("Trở lại",(dialog,which)->showSavedDownloads()).show();
    }
    /** Preview app-private photos offline, without requesting broad storage permissions.
     * Sampling limits decode size to avoid OOM on long invoice screenshots. */
    private void showSavedImage(File original){
        if(original==null||!original.isFile())return;
        Bitmap bitmap=null;
        try{
            File root=new File(activity.getFilesDir(),LOCAL_EXPORTS).getCanonicalFile();
            if(!original.getCanonicalFile().getParentFile().equals(root))
                throw new SecurityException("Ảnh không thuộc bộ nhớ AutoTax.");
            BitmapFactory.Options probe=new BitmapFactory.Options();
            probe.inJustDecodeBounds=true;BitmapFactory.decodeFile(original.getAbsolutePath(),probe);
            if(probe.outWidth<=0||probe.outHeight<=0)
                throw new IllegalStateException("Định dạng ảnh không hỗ trợ xem trước.");
            int sample=1;
            while(probe.outWidth/sample>2048||probe.outHeight/sample>2048)sample*=2;
            BitmapFactory.Options options=new BitmapFactory.Options();options.inSampleSize=sample;
            bitmap=BitmapFactory.decodeFile(original.getAbsolutePath(),options);
            if(bitmap==null)throw new IllegalStateException("Không giải mã được ảnh.");
            final Bitmap imageBitmap=bitmap;
            ImageView image=new ImageView(activity);
            image.setImageBitmap(imageBitmap);image.setAdjustViewBounds(true);
            image.setScaleType(ImageView.ScaleType.FIT_CENTER);
            ScrollView holder=new ScrollView(activity);
            holder.setFillViewport(true);
            holder.addView(image);
            AlertDialog dialog=new AlertDialog.Builder(activity)
                .setTitle(original.getName()).setView(holder)
                .setPositiveButton("Đóng",null)
                .setNeutralButton("Tệp đã lưu",(d,w)->showSavedDownloads()).create();
            dialog.setOnDismissListener(d->{image.setImageDrawable(null);imageBitmap.recycle();});
            dialog.show();
        }catch(Exception error){
            if(bitmap!=null&&!bitmap.isRecycled())bitmap.recycle();
            show("Không mở được ảnh đã lưu: "+error.getMessage());
        }
    }
    private void exportSavedFile(File original){
        Spool copy=null;boolean queued=false;
        try{
            File root=new File(activity.getFilesDir(),LOCAL_EXPORTS);
            if(!original.isFile()||!original.getCanonicalFile().getParentFile()
                .equals(root.getCanonicalFile()))
                throw new IllegalStateException("Tệp không nằm trong bộ nhớ AutoTax.");
            String mime=inferredMime(original.getName(),null);
            copy=new Spool("reexport"+counter.incrementAndGet(),
                File.createTempFile("autotax_reexport_",".partial",activity.getCacheDir()),
                original.getName(),mime);
            copyInto(original,copy.output);
            copy.output=null;
            copy.bytes=original.length();
            boolean exported=false;
            if(preferences.contains(FOLDER)){
                try{exported=intoSafFolder(copy);}
                catch(Exception ignored){preferences.edit().remove(FOLDER).apply();}
            }
            if(!exported){
                if(Build.VERSION.SDK_INT>=29){
                    intoPublicMediaStore(copy);
                }else{
                    synchronized(legacySaves){legacySaves.addLast(copy);}
                    queued=true;promptNextLegacy();
                }
            }
            show("Đã yêu cầu xuất lại: "+original.getName());
        }catch(Exception error){
            show("Không xuất lại được tệp: "+error.getMessage());
        }finally{if(copy!=null&&!queued)copy.delete();}
    }

    public void close(){
        for(Spool spool:spools.values())spool.delete();
        spools.clear();
    }
}
