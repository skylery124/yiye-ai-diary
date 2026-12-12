package cn.skylery.yiye;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

@CapacitorPlugin(name = "AndroidUpdates")
public class AndroidUpdates extends Plugin {
    private static final String RELEASE_API = "https://47.118.55.141/ai-diary/api/v1/android-releases/";
    private static final String MIME_APK = "application/vnd.android.package-archive";
    private static final int MAX_APK_BYTES = 20 * 1024 * 1024;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private File readyApk;

    @PluginMethod
    public void prepare(PluginCall call) {
        String token = call.getString("token", "");
        if (token.trim().isEmpty()) {
            call.reject("请先登录");
            return;
        }
        worker.execute(() -> {
            try {
                readyApk = null;
                JSONObject release = latestRelease(token);
                PackageInfo installed = installedPackage();
                if (release == null || release.getLong("version_code") <= PackageInfoCompat.getLongVersionCode(installed)) {
                    call.resolve(new JSObject().put("available", false));
                    return;
                }
                long version = release.getLong("version_code");
                int size = release.getInt("size_bytes");
                byte[] digest = decodeSha256(release.getString("sha256"));
                if (size < 1 || size > MAX_APK_BYTES) throw new IOException("更新包大小无效");

                File directory = new File(getContext().getCacheDir(), "android-updates");
                if (!directory.isDirectory() && !directory.mkdir()) throw new IOException("无法准备更新目录");
                File archive = new File(directory, version + ".apk");
                if (!archive.isFile() || archive.length() != size || !matchesDigest(archive, digest)) {
                    download(token, version, size, digest, archive);
                }
                verifyPackage(archive, installed, version);
                readyApk = archive;
                call.resolve(new JSObject()
                        .put("available", true)
                        .put("versionName", release.getString("version_name"))
                        .put("versionCode", version));
            } catch (Exception error) {
                call.reject("暂时无法准备更新，请稍后重试");
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        worker.execute(() -> {
            File archive = readyApk;
            if (archive == null || !archive.isFile()) {
                call.reject("请先检查更新");
                return;
            }
            getActivity().runOnUiThread(() -> {
                try {
                    if (!getContext().getPackageManager().canRequestPackageInstalls()) {
                        Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.fromParts("package", getContext().getPackageName(), null));
                        getActivity().startActivity(settings);
                        call.resolve(new JSObject().put("needsPermission", true));
                        return;
                    }
                    Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", archive);
                    Intent installer = new Intent(Intent.ACTION_VIEW);
                    installer.setDataAndType(uri, MIME_APK);
                    installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    getActivity().startActivity(installer);
                    call.resolve(new JSObject().put("needsPermission", false));
                } catch (RuntimeException error) {
                    call.reject("无法打开 Android 安装界面");
                }
            });
        });
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        try {
            call.resolve(new JSObject().put(
                    "granted",
                    getContext().getPackageManager().canRequestPackageInstalls()
            ));
        } catch (RuntimeException error) {
            call.reject("无法检查 Android 安装权限");
        }
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
        super.handleOnDestroy();
    }

    private HttpsURLConnection connect(String path, String token) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(RELEASE_API + path).openConnection();
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(15000);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Authorization", "Bearer " + token);
        return connection;
    }

    private JSONObject latestRelease(String token) throws Exception {
        HttpsURLConnection connection = connect("latest", token);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("无法获取更新信息");
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[1024];
                int length;
                while ((length = input.read(buffer)) != -1) {
                    if (output.size() + length > 4096) throw new IOException("更新信息过大");
                    output.write(buffer, 0, length);
                }
                return new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8)).optJSONObject("release");
            }
        } finally {
            connection.disconnect();
        }
    }

    private void download(String token, long version, int size, byte[] expected, File archive) throws Exception {
        File temporary = File.createTempFile("update-", ".tmp", archive.getParentFile());
        HttpsURLConnection connection = connect("apk/" + version, token);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("无法下载更新包");
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream input = connection.getInputStream();
                 FileOutputStream output = new FileOutputStream(temporary)) {
                byte[] buffer = new byte[8192];
                int written = 0;
                int length;
                while ((length = input.read(buffer)) != -1) {
                    written += length;
                    if (written > size) throw new IOException("更新包大小无效");
                    digest.update(buffer, 0, length);
                    output.write(buffer, 0, length);
                }
                if (written != size || !MessageDigest.isEqual(digest.digest(), expected)) {
                    throw new IOException("更新包校验失败");
                }
            }
            if (!temporary.renameTo(archive)) throw new IOException("无法保存更新包");
        } finally {
            connection.disconnect();
            temporary.delete();
        }
    }

    private boolean matchesDigest(File archive, byte[] expected) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(archive)) {
            byte[] buffer = new byte[8192];
            int length;
            while ((length = input.read(buffer)) != -1) digest.update(buffer, 0, length);
        }
        return MessageDigest.isEqual(digest.digest(), expected);
    }

    private byte[] decodeSha256(String hex) throws IOException {
        if (!hex.matches("[0-9a-f]{64}")) throw new IOException("更新包校验值无效");
        byte[] bytes = new byte[32];
        for (int offset = 0; offset < bytes.length; offset++) {
            bytes[offset] = (byte) Integer.parseInt(hex.substring(offset * 2, offset * 2 + 2), 16);
        }
        return bytes;
    }

    private int signingFlags() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }

    private PackageInfo installedPackage() throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), signingFlags());
    }

    private Signature[] signers(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= 28) {
            return info.signingInfo == null ? new Signature[0] : info.signingInfo.getApkContentsSigners();
        }
        return info.signatures == null ? new Signature[0] : info.signatures;
    }

    private void verifyPackage(File archive, PackageInfo installed, long version) throws IOException {
        PackageInfo candidate = getContext().getPackageManager().getPackageArchiveInfo(archive.getPath(), signingFlags());
        if (candidate == null || !installed.packageName.equals(candidate.packageName)
                || PackageInfoCompat.getLongVersionCode(candidate) != version) {
            throw new IOException("更新包的应用或版本不符");
        }
        Signature[] expected = signers(installed);
        if (expected.length == 0 || !new HashSet<>(Arrays.asList(expected)).equals(
                new HashSet<>(Arrays.asList(signers(candidate))))) {
            throw new IOException("更新包签名不符");
        }
    }
}
