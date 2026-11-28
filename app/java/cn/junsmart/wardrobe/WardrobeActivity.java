package cn.junsmart.wardrobe;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.File;
import java.io.IOException;

public final class WardrobeActivity extends Activity {
    private static final String HOST = "wardrobe.local";
    private static final String HOME_PAGE = "https://" + HOST + "/index.html";
    private static final int PICK_IMAGE = 41;
    private static final int CAPTURE_IMAGE = 42;
    private WebView web;
    private AndroidBackup backup;
    private ValueCallback<Uri[]> upload;
    private Uri cameraUri;
    private File cameraFile;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        FrameLayout content = new FrameLayout(this);
        content.addView(web, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        int paper = Color.rgb(253, 252, 250);
        content.setBackgroundColor(paper);
        getWindow().getDecorView().setBackgroundColor(paper);
        getWindow().setStatusBarColor(paper);
        getWindow().setNavigationBarColor(Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            content.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = windowInsets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        web.setBackgroundColor(paper);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        backup = new AndroidBackup(this);
        web.addJavascriptInterface(backup, "WardrobeAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!isLocal(uri) || !"/index.html".equals(uri.getPath())) return notFound();
                try {
                    return new WebResourceResponse("text/html", "UTF-8", getAssets().open("index.html"));
                } catch (IOException missing) {
                    return notFound();
                }
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isLocal(uri)) return false;
                if (request.isForMainFrame() && request.hasGesture() &&
                    ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException missing) {
                        toast("手机上没有可以打开链接的应用");
                    }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (upload != null) upload.onReceiveValue(null);
                upload = callback;
                try {
                    if (params.isCaptureEnabled()) openCamera();
                    else openDocument(params.getAcceptTypes());
                } catch (IOException | ActivityNotFoundException | SecurityException unavailable) {
                    clearCamera();
                    finishUpload(null);
                    toast(params.isCaptureEnabled() ? "无法打开相机，可使用选图" : "无法打开文件选择器");
                }
                return true;
            }
        });
        setContentView(content);
        web.loadUrl(HOME_PAGE);
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && uri.getPort() == -1;
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
    }

    private void openDocument(String[] acceptedTypes) {
        boolean imagesOnly = true;
        for (String type : acceptedTypes) {
            if (type.contains("json")) imagesOnly = false;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(imagesOnly ? "image/*" : "*/*");
        startActivityForResult(intent, PICK_IMAGE);
    }

    private void openCamera() throws IOException {
        cameraFile = CameraFileProvider.newPhoto(getCacheDir());
        cameraUri = new Uri.Builder().scheme("content").authority(CameraFileProvider.AUTHORITY)
            .appendPath(cameraFile.getName()).build();
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
        intent.setClipData(ClipData.newRawUri("Photo", cameraUri));
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(intent, CAPTURE_IMAGE);
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == AndroidBackup.REQUEST_CODE) {
            backup.onActivityResult(result, data);
        } else if (code == PICK_IMAGE) {
            Uri picked = result == RESULT_OK && data != null ? data.getData() : null;
            finishUpload(picked);
        } else if (code == CAPTURE_IMAGE) {
            if (result == RESULT_OK && cameraFile != null && cameraFile.length() > 0) {
                revokeUriPermission(cameraUri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                finishUpload(cameraUri);
                cameraFile = null;
                cameraUri = null;
            } else {
                clearCamera();
                finishUpload(null);
            }
        }
    }

    private void clearCamera() {
        if (cameraUri != null) revokeUriPermission(cameraUri,
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if (cameraFile != null) cameraFile.delete();
        cameraUri = null;
        cameraFile = null;
    }

    private void finishUpload(Uri uri) {
        ValueCallback<Uri[]> callback = upload;
        upload = null;
        if (callback != null) callback.onReceiveValue(uri != null ? new Uri[]{ uri } : null);
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("Boolean(window.closeWardrobeDialog && window.closeWardrobeDialog())", result -> {
            if (!"true".equals(result)) super.onBackPressed();
        });
    }

    @Override protected void onDestroy() {
        finishUpload(null);
        clearCamera();
        backup.close();
        web.destroy();
        super.onDestroy();
    }
}
