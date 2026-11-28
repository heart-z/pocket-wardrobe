package cn.junsmart.wardrobe;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

public final class CameraFileProvider extends ContentProvider {
    static final String AUTHORITY = "cn.junsmart.wardrobe.camera";

    @Override public boolean onCreate() { return true; }

    static File newPhoto(File cache) throws IOException {
        File directory = new File(cache, "camera");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("No camera cache");
        File[] images = directory.listFiles();
        if (images != null) {
            long cutoff = System.currentTimeMillis() - 24 * 60 * 60 * 1000L;
            for (File image : images) {
                if (image.lastModified() < cutoff) image.delete();
            }
        }
        return File.createTempFile("capture-", ".jpg", directory);
    }

    private File photo(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (uri.getPathSegments().size() != 1 || name == null || !name.matches("capture-[A-Za-z0-9._-]+\\.jpg")) {
            throw new FileNotFoundException("Unknown photo");
        }
        File file = new File(new File(getContext().getCacheDir(), "camera"), name);
        if (!file.isFile()) throw new FileNotFoundException(name);
        return file;
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(photo(uri), ParcelFileDescriptor.parseMode(mode));
    }

    @Override public String getType(Uri uri) { return "image/jpeg"; }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        String[] columns = projection != null ? projection : new String[]{ OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor cursor = new MatrixCursor(columns, 1);
        try {
            File file = photo(uri);
            MatrixCursor.RowBuilder row = cursor.newRow();
            for (String column : columns) {
                if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(file.getName());
                else if (OpenableColumns.SIZE.equals(column)) row.add(file.length());
                else row.add(null);
            }
        } catch (FileNotFoundException ignored) {
            return cursor;
        }
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { throw new UnsupportedOperationException(); }
}
