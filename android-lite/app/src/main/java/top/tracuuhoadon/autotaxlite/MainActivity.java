package top.tracuuhoadon.autotaxlite;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private static final String SITE = "https://tracuuhoadon.top";
    private static final int CHOOSE_FILE = 1027;
    private boolean fullEdition;
    private WebView web;
    private ValueCallback<Uri[]> fileChooser;
    private AutoTaxDownloads downloads;
    private View splash;
    private long splashBegan;
    private boolean splashFinished;

    // The screen-protection flag follows the actual WebView route.
    // Keep it enabled for / and /lite/ only, not /admin, /signin or other routes.
    private void updateCaptureGuard(String rawUrl) {
        boolean protect = false;
        try {
            Uri parsed = Uri.parse(rawUrl);
            String host = parsed.getHost();
            String path = parsed.getPath();
            if (path == null || path.isEmpty()) path = "/";
            protect = "https".equalsIgnoreCase(parsed.getScheme())
                && "tracuuhoadon.top".equalsIgnoreCase(host)
                && ("/".equals(path) || "/lite".equals(path)
                    || path.startsWith("/lite/"));
        } catch (Exception ignored) {}
        if (protect) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    private void dismissSplash() {
        if(splash==null||splashFinished)return;
        splashFinished=true;
        long remaining=Math.max(0,1050-(SystemClock.uptimeMillis()-splashBegan));
        splash.postDelayed(()->{
            if(splash!=null){
                splash.animate().alpha(0f).setDuration(240).withEndAction(()->{
                    if(splash!=null){splash.setVisibility(View.GONE);splash=null;}
                }).start();
            }
        },remaining);
    }
    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
    private TextView text(String value, int size, int color) {
        TextView label = new TextView(this);
        label.setText(value);
        label.setTextColor(color);
        label.setTextSize(size);
        label.setGravity(Gravity.CENTER);
        return label;
    }
    private void load(String path) {
        if (web != null) web.loadUrl(SITE + path);
    }
    private TextView action(String caption, String url) {
        TextView btn = text(caption, 10, Color.WHITE);
        btn.setGravity(Gravity.CENTER);
        btn.setMinHeight(dp(50));
        btn.setMaxLines(2);
        btn.setPadding(dp(3), dp(3), dp(3), dp(3));
        btn.setContentDescription("Mở " + caption);
        btn.setOnClickListener(v -> load(url));
        btn.setLayoutParams(new LinearLayout.LayoutParams(0, dp(54), 1f));
        return btn;
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Android blocks screenshots, MediaProjection screen-recording and
        // insecure task previews for this Activity and its embedded WebView.
        // Browser/PWA pages cannot enforce this flag themselves.
        // FLAG_SECURE is now scoped to / and /lite/ (see updateCaptureGuard).
        // The debug ".test" suffix must not make the Full edition render as Lite.
        fullEdition = getPackageName().endsWith(".full") || getPackageName().contains(".full.test") || getPackageName().endsWith(".full.r2");
        updateCaptureGuard(SITE + (fullEdition ? "/" : "/lite/"));
        getWindow().setStatusBarColor(Color.rgb(6, 16, 25));
        getWindow().setNavigationBarColor(Color.rgb(6, 16, 25));
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        WebView.setWebContentsDebuggingEnabled(false);

        LinearLayout shell = new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);
        shell.setBackgroundColor(Color.rgb(7, 18, 29));
        shell.setOnApplyWindowInsetsListener((view, insets) -> {
            int top, bottom, left, right;
            if (Build.VERSION.SDK_INT >= 30) {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout());
                top = safe.top; bottom = safe.bottom; left = safe.left; right = safe.right;
            } else {
                top = insets.getSystemWindowInsetTop();
                bottom = insets.getSystemWindowInsetBottom();
                left = insets.getSystemWindowInsetLeft();
                right = insets.getSystemWindowInsetRight();
            }
            view.setPadding(left, top, right, bottom);
            return insets;
        });
        FrameLayout frame=new FrameLayout(this);
        frame.addView(shell,new FrameLayout.LayoutParams(-1,-1));
        setContentView(frame);
        shell.requestApplyInsets();
        splashBegan=SystemClock.uptimeMillis();

        // V1.2.3: no native header. The Web page owns its own header.
        web = new WebView(this);
        downloads=new AutoTaxDownloads(this,web);
        web.addJavascriptInterface(downloads.jsBridge(),"AutoTaxAndroid");
        web.setBackgroundColor(Color.rgb(10, 16, 24));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        shell.addView(web, new LinearLayout.LayoutParams(-1, 0, 1f));

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true); // WebView storage stays in this APK's private app sandbox.
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) settings.setSafeBrowsingEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() +
            " AutoTaxApp/1.3.0.1 " + (fullEdition ? "Full" : "Lite"));

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap favicon) {
                super.onPageStarted(view,url,favicon);
                updateCaptureGuard(url);
                downloads.setMainFrameUrl(url);
            }
            @Override public void onPageFinished(WebView view,String url) {
                super.onPageFinished(view,url);
                downloads.setMainFrameUrl(url);
                if(url!=null&&url.startsWith(SITE+"/"))
                    view.evaluateJavascript(downloads.installScript(),null);
                dismissSplash();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if (url == null || !"https".equalsIgnoreCase(url.getScheme())) return true;
                String host = url.getHost();
                if ("tracuuhoadon.top".equalsIgnoreCase(host)) return false;
                if (AutoTaxDownloads.looksLikeDownloadUrl(url) &&
                    downloads.handleHttpDownload(url.toString(),
                        web.getSettings().getUserAgentString(),null,null,-1)) return true;
                try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                catch (Exception ex) {
                    Toast.makeText(MainActivity.this, "Không mở được liên kết ngoài.", Toast.LENGTH_SHORT).show();
                }
                return true;
            }
            @Override public void onPageCommitVisible(WebView view, String url) {
                super.onPageCommitVisible(view, url);
                // APK owns navigation/footer. Hide the Web header before first visible paint.
                view.evaluateJavascript(
                    "(function(){document.documentElement.dataset.autotaxRuntime='apk';window.__AUTOTAX_RUNTIME='apk';window.__AUTOTAX_STORAGE_SCOPE='app';"+
                    "var s=document.getElementById('autotax-apk-native-style');"+
                    "if(!s){s=document.createElement('style');s.id='autotax-apk-native-style';"+
                    "s.textContent='body>header,.topbar,#autotaxPwaLaunch,#appsHeaderDownloadBtn,#autotaxInstallApp{display:none!important}';"+
                    "document.head.appendChild(s)}})();", null);
                if(url!=null&&url.startsWith(SITE+"/"))
                    view.evaluateJavascript(downloads.installScript(),null);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()){
                    dismissSplash();
                    Toast.makeText(MainActivity.this,
                        "Không tải được AutoTax. Kiểm tra Internet rồi thử lại.", Toast.LENGTH_LONG).show();
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view,
                ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChooser != null) fileChooser.onReceiveValue(null);
                fileChooser = callback;
                try {
                    startActivityForResult(params.createIntent(), CHOOSE_FILE);
                    return true;
                } catch (Exception ex) {
                    fileChooser = null;
                    callback.onReceiveValue(null);
                    Toast.makeText(MainActivity.this, "Không có ứng dụng chọn tệp",
                        Toast.LENGTH_SHORT).show();
                    return true;
                }
            }
        });
        // HTTP(S) files use Android's DownloadManager; blob/data links use
        // the bounded JavaScript-to-native bridge for MediaStore or SAF.
        web.setDownloadListener((url,userAgent,contentDisposition,mimeType,length)->
            downloads.handleHttpDownload(url,userAgent,contentDisposition,mimeType,length));
        // Long-press an HTTPS image in the APK to save it natively. WebView
        // blobs and data: screenshots are handled by the private bridge.
        web.setOnLongClickListener(view -> {
            WebView.HitTestResult hit=web.getHitTestResult();
            if(hit==null)return false;
            int kind=hit.getType();
            if(kind!=WebView.HitTestResult.IMAGE_TYPE &&
               kind!=WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)return false;
            String url=hit.getExtra();
            if(url==null||!url.startsWith("https://"))return false;
            return downloads.handleHttpDownload(url,web.getSettings().getUserAgentString(),
                null,null,-1L);
        });


        // Native footer is the APK navigation. Both editions always have 4 items.
        LinearLayout nav = new LinearLayout(this);
        nav.setGravity(Gravity.CENTER_VERTICAL);
        nav.setBackgroundColor(Color.rgb(13, 44, 59));
        shell.addView(nav, new LinearLayout.LayoutParams(-1, dp(54)));
        nav.addView(action("Tra cứu HĐĐT", fullEdition ? "/" : "/lite/"));
        nav.addView(action("Tra cứu MST", "/mst"));
        nav.addView(action("Báo giá HĐĐT", "/hddt/?autotax_panel=hddt"));
        nav.addView(action("Tài khoản", "/?panel=account"));

        // Native offline file shelf; remains available without loading the website.
        TextView savedFiles=text("Tệp đã lưu",12,Color.WHITE);
        savedFiles.setTypeface(null,android.graphics.Typeface.BOLD);
        savedFiles.setPadding(dp(10),0,dp(10),0);
        savedFiles.setContentDescription("Xem và xuất lại tệp đã tải trong AutoTax");
        GradientDrawable shelfBackground=new GradientDrawable();
        shelfBackground.setColor(Color.rgb(13,76,100));
        shelfBackground.setCornerRadius(dp(12));
        shelfBackground.setStroke(dp(1),Color.rgb(54,164,210));
        savedFiles.setBackground(shelfBackground);
        savedFiles.setElevation(dp(6));
        FrameLayout.LayoutParams shelfPosition=new FrameLayout.LayoutParams(
            dp(92),dp(39),Gravity.END|Gravity.BOTTOM);
        shelfPosition.setMargins(dp(8),0,dp(10),dp(66));
        frame.addView(savedFiles,shelfPosition);
        savedFiles.setOnClickListener(v->downloads.showSavedDownloads());

        // Native overlay, identical on Full and Lite. The image is an exact
        // unmodified copy of the supplied AutoTax full wordmark, not a launcher
        // favicon with a square background. All splash content is centered.
        FrameLayout launch=new FrameLayout(this);
        launch.setBackgroundColor(Color.rgb(7,18,29));

        LinearLayout middle=new LinearLayout(this);
        middle.setOrientation(LinearLayout.VERTICAL);
        middle.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams middleFrame=new FrameLayout.LayoutParams(
            -1,-2,Gravity.CENTER);
        middleFrame.setMargins(dp(18),0,dp(18),0);

        ImageView logo=new ImageView(this);
        logo.setImageResource(R.drawable.autotax_splash_wordmark);
        logo.setBackgroundColor(Color.TRANSPARENT);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        logo.setAdjustViewBounds(true);
        LinearLayout.LayoutParams logoParams=new LinearLayout.LayoutParams(
            -1,dp(145));
        logoParams.bottomMargin=dp(28);
        middle.addView(logo,logoParams);

        TextView headline=text("Tải Hoá Đơn Điện Tử\nHàng Loạt",19,Color.WHITE);
        headline.setTypeface(null,android.graphics.Typeface.BOLD);
        headline.setLineSpacing(dp(3),1f);
        middle.addView(headline,new LinearLayout.LayoutParams(-1,-2));
        launch.addView(middle,middleFrame);

        TextView copyright=text(
            "Copyright © 2026 AutoTax\nPhương Thảo Florist. All rights reserved.",
            12,Color.rgb(188,198,210));
        copyright.setLineSpacing(dp(2),1f);
        FrameLayout.LayoutParams footer=new FrameLayout.LayoutParams(
            -1,-2,Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
        footer.setMargins(dp(12),0,dp(12),dp(26));
        launch.addView(copyright,footer);
        frame.addView(launch,new FrameLayout.LayoutParams(-1,-1));
        splash=launch;
        splash.postDelayed(this::dismissSplash,8500);

        if (saved == null) load(fullEdition ? "/" : "/lite/");
        else web.restoreState(saved);
    }

    @Override protected void onPause(){
        CookieManager.getInstance().flush();
        super.onPause();
    }
    @Override protected void onSaveInstanceState(Bundle out) {
        if (web != null) web.saveState(out);
        super.onSaveInstanceState(out);
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if(request==AutoTaxDownloads.PICK_FOLDER||request==AutoTaxDownloads.SAVE_LEGACY){
            if(downloads!=null)downloads.onActivityResult(request,result,data);
            return;
        }
        if (request != CHOOSE_FILE || fileChooser == null) return;
        fileChooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        fileChooser = null;
    }
    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        if (fileChooser != null) { fileChooser.onReceiveValue(null); fileChooser = null; }
        if(downloads!=null){downloads.close();downloads=null;}
        if (web != null) { web.stopLoading(); web.destroy(); web = null; }
        super.onDestroy();
    }
}
