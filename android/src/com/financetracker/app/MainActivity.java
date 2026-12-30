package com.financetracker.app;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Shows the Finance Tracker web app full-screen and gives it a few phone features. */
public class MainActivity extends Activity {
    static final String HOST = "nickob90-ops.github.io";
    static final String URL = "https://" + HOST + "/Financetracker/";
    static final int VERSION = 2;
    private static final int REQ_FILES = 1, REQ_SAVE = 2;
    private static final long MAX_SHARED_BYTES = 25L * 1024 * 1024;

    private WebView web;
    /** only our own site may use the phone features */
    private volatile boolean trusted;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingSave;
    private final List<JSONObject> shared = java.util.Collections.synchronizedList(new ArrayList<>());

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // keep your money out of the recent-apps screen
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        else getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        colourBars();
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setUserAgentString(s.getUserAgentString() + " FinancesApp/" + VERSION);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                trusted = url != null && HOST.equals(Uri.parse(url).getHost());
                super.onPageStarted(view, url, icon);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                // other websites (e.g. debt charities) open in the browser
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                boolean imagesOnly = true;
                for (String t : params.getAcceptTypes()) if (t != null && !t.isEmpty() && !t.startsWith("image/")) imagesOnly = false;
                i.setType(imagesOnly && params.getAcceptTypes().length > 0 && !params.getAcceptTypes()[0].isEmpty() ? "image/*" : "*/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(i, REQ_FILES);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "FT_native");
        setContentView(web);
        takeIntent(getIntent());
        if (state != null) web.restoreState(state);
        else web.loadUrl(URL);
    }

    private void colourBars() {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        Window w = getWindow();
        int bg = dark ? Color.parseColor("#0f1114") : Color.parseColor("#f3f4f6");
        w.setStatusBarColor(bg);
        w.setNavigationBarColor(bg);
        View d = w.getDecorView();
        int flags = d.getSystemUiVisibility();
        if (dark) flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        d.setSystemUiVisibility(flags);
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        colourBars();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (takeIntent(intent)) web.evaluateJavascript("window.ftNativeShared && ftNativeShared()", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        // Samsung and others sometimes stop the listener; ask Android to reconnect it
        if (hasAccess()) {
            try { NotificationListenerService.requestRebind(new ComponentName(this, PayListener.class)); } catch (Exception ignored) { }
        }
        web.evaluateJavascript("window.ftNativeResume && ftNativeResume()", null);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.ftNativeBack ? ftNativeBack() : false", v -> {
            if (!"true".equals(v)) moveTaskToBack(true);
        });
    }

    /** Files shared into the app from another app (statements, bills, screenshots). */
    private boolean takeIntent(Intent intent) {
        if (intent == null) return false;
        String a = intent.getAction();
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(a)) {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        }
        if (uris.isEmpty()) return false;
        shared.clear();
        for (Uri u : uris) {
            try {
                JSONObject o = new JSONObject();
                o.put("name", nameOf(u));
                String type = getContentResolver().getType(u);
                o.put("type", type == null ? "" : type);
                o.put("b64", Base64.encodeToString(readAll(u), Base64.NO_WRAP));
                shared.add(o);
            } catch (Exception e) {
                Toast.makeText(this, "Couldn't open a shared file", Toast.LENGTH_SHORT).show();
            }
        }
        setIntent(new Intent(Intent.ACTION_MAIN));
        return !shared.isEmpty();
    }

    private String nameOf(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null) return n;
            }
        } catch (Exception ignored) { }
        String p = u.getLastPathSegment();
        return p == null ? "shared" : p;
    }

    private byte[] readAll(Uri u) throws Exception {
        try (InputStream in = getContentResolver().openInputStream(u)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            long total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_SHARED_BYTES) throw new Exception("too big");
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req == REQ_FILES) {
            if (fileCallback == null) return;
            Uri[] picked = null;
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    picked = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) picked[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    picked = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(picked);
            fileCallback = null;
        } else if (req == REQ_SAVE) {
            String text = pendingSave;
            pendingSave = null;
            if (result != RESULT_OK || data == null || data.getData() == null || text == null) {
                Toast.makeText(this, "Backup not saved", Toast.LENGTH_SHORT).show();
                return;
            }
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
                Toast.makeText(this, "Backup saved", Toast.LENGTH_SHORT).show();
                if (web != null && trusted) web.evaluateJavascript("window.ftBackupSaved && window.ftBackupSaved()", null);
            } catch (Exception e) {
                Toast.makeText(this, "Couldn't save the backup", Toast.LENGTH_LONG).show();
            }
        }
    }

    boolean hasAccess() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        return nm != null && nm.isNotificationListenerAccessGranted(new ComponentName(this, PayListener.class));
    }

    /** What the web app can ask the phone to do. */
    final class Bridge {
        @JavascriptInterface public int version() { return VERSION; }

        @JavascriptInterface public boolean hasAccess() { return trusted && MainActivity.this.hasAccess(); }

        @JavascriptInterface public void openAccess() {
            if (!trusted) return;
            runOnUiThread(() -> {
                Intent i;
                if (Build.VERSION.SDK_INT >= 30) {
                    i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
                    i.putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(MainActivity.this, PayListener.class).flattenToString());
                } else {
                    i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                }
                try { startActivity(i); }
                catch (Exception e) {
                    try { startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)); } catch (Exception ignored) { }
                }
            });
        }

        @JavascriptInterface public String peekNotes() { return trusted ? PayStore.peek(MainActivity.this) : "[]"; }

        @JavascriptInterface public void ackNotes(String idsJson) { if (trusted) PayStore.ack(MainActivity.this, idsJson); }

        @JavascriptInterface public int sharedCount() { return trusted ? shared.size() : 0; }

        @JavascriptInterface public String sharedFile(int i) { return trusted && i >= 0 && i < shared.size() ? shared.get(i).toString() : ""; }

        @JavascriptInterface public void clearShared() { shared.clear(); }

        /** Save a file where the person chooses (Downloads, Google Drive...). */
        @JavascriptInterface public void saveFile(String name, String mime, String text) {
            if (!trusted) return;
            runOnUiThread(() -> {
                pendingSave = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime == null || mime.isEmpty() ? "application/json" : mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, REQ_SAVE); }
                catch (Exception e) { pendingSave = null; Toast.makeText(MainActivity.this, "Couldn't open the save screen", Toast.LENGTH_LONG).show(); }
            });
        }
    }
}
