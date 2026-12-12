package cn.skylery.yiye;

import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean keyboardVisible;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AndroidUpdates.class);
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
    }
}
