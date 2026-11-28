package cn.junsmart.wardrobe;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.regex.Pattern;

public final class AndroidBackup {
    static final int REQUEST_CODE = 43;
    private static final int MAX_BACKUP_BYTES = 128 * 1024 * 1024;
    private static final int MAX_CHUNK_LENGTH = 64 * 1024;
    private static final long STALE_AFTER = 24 * 60 * 60 * 1000L;
    private static final Pattern NAME = Pattern.compile("随身衣橱备份-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.json");
    private static final Pattern ENCODED_BYTES = Pattern.compile("[A-Za-z0-9+/]+={0,2}");

    private enum Phase { RECEIVING, CHOOSING, COPYING }

    private static final class Transfer {
        final File file;
        final String name;
        OutputStream output;
        int bytes;
        Phase phase = Phase.RECEIVING;

        Transfer(File file, String name) {
            this.file = file;
            this.name = name;
        }
    }

    private final Activity activity;
    private final Context application;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Transfer active;
    private boolean closed;

    AndroidBackup(Activity activity) {
        this.activity = activity;
        application = activity.getApplicationContext();
    }

    @JavascriptInterface public synchronized boolean beginBackup(String name) {
        if (closed || name == null || !NAME.matcher(name).matches()) return false;
        if (active != null) {
            notifyUser("已有一份备份正在处理");
            return false;
        }
        try {
            File directory = new File(application.getCacheDir(), "backup-export");
            if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cache unavailable");
            File[] stale = directory.listFiles((dir, entry) -> entry.startsWith("backup-") && entry.endsWith(".tmp"));
            if (stale != null) {
                long cutoff = System.currentTimeMillis() - STALE_AFTER;
                for (File entry : stale) {
                    if (entry.lastModified() < cutoff) entry.delete();
                }
            }
            active = new Transfer(File.createTempFile("backup-", ".tmp", directory), name);
            active.output = new BufferedOutputStream(new FileOutputStream(active.file));
            return true;
        } catch (IOException | SecurityException error) {
            if (active != null) clear(active);
            notifyUser("无法准备备份文件");
            return false;
        }
    }

    @JavascriptInterface public synchronized boolean appendBackup(String chunk) {
        if (active == null || active.phase != Phase.RECEIVING) return false;
        if (chunk == null || chunk.length() > MAX_CHUNK_LENGTH || chunk.length() % 4 != 0 ||
                !ENCODED_BYTES.matcher(chunk).matches()) {
            clear(active);
            return false;
        }
        try {
            byte[] bytes = Base64.decode(chunk, Base64.NO_WRAP);
            if (bytes.length > MAX_BACKUP_BYTES - active.bytes) {
                clear(active);
                return false;
            }
            active.output.write(bytes);
            active.bytes += bytes.length;
            return true;
        } catch (IOException | IllegalArgumentException error) {
            clear(active);
            return false;
        }
    }

    @JavascriptInterface public synchronized boolean finishBackup() {
        Transfer transfer = active;
        if (transfer == null || transfer.phase != Phase.RECEIVING) return false;
        try {
            if (transfer.bytes == 0) throw new IOException("Empty backup");
            transfer.output.close();
            transfer.output = null;
        } catch (IOException error) {
            clear(transfer);
            return false;
        }
        transfer.phase = Phase.CHOOSING;
        main.post(() -> chooseLocation(transfer));
        return true;
    }

    @JavascriptInterface public synchronized void abortBackup() {
        if (active != null && active.phase == Phase.RECEIVING) clear(active);
    }

    private synchronized void chooseLocation(Transfer transfer) {
        if (active != transfer || closed) return;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, transfer.name);
        try {
            activity.startActivityForResult(intent, REQUEST_CODE);
        } catch (ActivityNotFoundException | SecurityException error) {
            clear(transfer);
            notifyUser("无法打开系统文件选择器");
        }
    }

    synchronized void onActivityResult(int result, Intent data) {
        Transfer transfer = active;
        if (transfer == null || transfer.phase != Phase.CHOOSING) return;
        Uri destination = data == null ? null : data.getData();
        if (result != Activity.RESULT_OK) {
            clear(transfer);
            notifyUser("已取消保存备份");
        } else if (destination == null || !"content".equals(destination.getScheme())) {
            clear(transfer);
            notifyUser("无法读取备份保存位置");
        } else {
            transfer.phase = Phase.COPYING;
            new Thread(() -> copyToDocument(transfer, destination), "wardrobe-backup").start();
        }
    }

    private void copyToDocument(Transfer transfer, Uri destination) {
        ContentResolver resolver = application.getContentResolver();
        String message = "备份已保存";
        try (FileInputStream input = new FileInputStream(transfer.file);
                OutputStream output = resolver.openOutputStream(destination, "wt")) {
            if (output == null) throw new IOException("Output unavailable");
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        } catch (IOException | RuntimeException error) {
            message = "备份保存失败，请检查目标位置";
        } finally {
            synchronized (this) { clear(transfer); }
        }
        notifyUser(message);
    }

    synchronized void close() {
        closed = true;
        if (active != null && active.phase != Phase.COPYING) clear(active);
    }

    private void clear(Transfer transfer) {
        if (transfer.output != null) {
            try { transfer.output.close(); } catch (IOException ignored) { }
        }
        transfer.file.delete();
        if (active == transfer) active = null;
    }

    private void notifyUser(String message) {
        main.post(() -> Toast.makeText(application, message, Toast.LENGTH_SHORT).show());
    }
}
