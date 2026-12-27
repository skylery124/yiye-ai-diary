package cn.skylery.yiye;

import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean keyboardVisible;
    private AppLockController appLock;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AndroidUpdates.class);
        registerPlugin(AppLock.class);
        registerPlugin(DiaryExport.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            boolean visible = insets.isVisible(WindowInsetsCompat.Type.ime());
            if (visible != keyboardVisible) {
                keyboardVisible = visible;
                getBridge().triggerWindowJSEvent("yiye-keyboard", "{\"visible\":" + visible + "}");
            }
            return ViewCompat.onApplyWindowInsets(view, insets);
        });
        ViewCompat.requestApplyInsets(content);
        appLock = new AppLockController(this);
    }

    AppLockController appLock() {
        return appLock;
    }

    @Override
    protected void onPostResume() {
        super.onPostResume();
        appLock.resume();
    }

    @Override
    public void onPause() {
        appLock.pause();
        super.onPause();
    }
}
