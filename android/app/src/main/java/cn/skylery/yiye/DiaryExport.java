package cn.skylery.yiye;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "DiaryExport")
public class DiaryExport extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void save(PluginCall call) {
        String format = call.getString("format", "");
        String filename = call.getString("filename", "");
        String content = call.getString("content");
        String mime = switch (format) {
            case "md" -> "text/markdown";
            case "json" -> "application/json";
            case "csv" -> "text/csv";
            default -> null;
        };
        if (mime == null || !filename.matches("yiye-diaries-[0-9-]+\\." + format)
                || content == null) {
            call.reject("导出文件无效");
            return;
        }
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        picker.addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType(mime);
        picker.putExtra(Intent.EXTRA_TITLE, filename);
        call.getData().remove("content");
        worker.execute(() -> {
            File staged = null;
            try {
                staged = File.createTempFile("diary-export-", ".tmp", getContext().getCacheDir());
                try (OutputStream output = new FileOutputStream(staged)) {
                    output.write(content.getBytes(StandardCharsets.UTF_8));
                }
            } catch (IOException error) {
                if (staged != null) staged.delete();
                call.reject("无法准备导出文件");
                return;
            }
            File prepared = staged;
            call.getData().put("stagedExport", prepared.getName());
            getActivity().runOnUiThread(() -> {
                try {
                    startActivityForResult(call, picker, "saveDocument");
                } catch (RuntimeException error) {
                    prepared.delete();
                    call.reject("无法打开系统文件选择器");
                }
            });
        });
    }

    @ActivityCallback
    private void saveDocument(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String staged = call.getString("stagedExport", "");
        if (!staged.matches("diary-export-[0-9]+\\.tmp")) {
            call.reject("导出文件已失效，请重试");
            return;
        }
        File prepared = new File(getContext().getCacheDir(), staged);
        Intent data = result.getData();
        Uri destination = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || destination == null) {
            prepared.delete();
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        worker.execute(() -> {
            try (FileInputStream input = new FileInputStream(prepared);
                 OutputStream output = getContext().getContentResolver().openOutputStream(destination, "wt")) {
                if (output == null) throw new IOException("Unable to open export destination");
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                }
            } catch (IOException | RuntimeException error) {
                call.reject("无法保存文件，请选择其他位置重试");
                return;
            } finally {
                prepared.delete();
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
        super.handleOnDestroy();
    }
}
