package cn.skylery.yiye;

import android.app.KeyguardManager;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

final class AppLockController {
    private static final String ENABLED = "enabled";
    private static final long LOCK_DELAY_MS = 60_000L;
    private static final int AUTHENTICATORS = BiometricManager.Authenticators.BIOMETRIC_WEAK
        | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    private final MainActivity activity;
    private final SharedPreferences preferences;
    private final View webView;
    private final View cover;
    private final TextView message;
    private final View unlockButton;
    private final OnBackPressedCallback lockedBack;
    private final BiometricPrompt prompt;
    private boolean enabled;
    private boolean locked;
    private boolean foreground;
    private boolean authenticating;
    private long pausedAt = -1;
    private PluginCall settingsCall;
    private boolean requestedEnabled;

    AppLockController(MainActivity activity) {
        this.activity = activity;
        preferences = activity.getSharedPreferences("yiye_app_lock", MainActivity.MODE_PRIVATE);
        enabled = preferences.getBoolean(ENABLED, false);
        locked = enabled;
        webView = activity.getBridge().getWebView();
        ViewGroup content = activity.findViewById(android.R.id.content);
        cover = activity.getLayoutInflater().inflate(R.layout.app_lock_cover, content, false);
        message = cover.findViewById(R.id.appLockMessage);
        unlockButton = cover.findViewById(R.id.appLockUnlock);
        unlockButton.setOnClickListener(view -> authenticate());
        content.addView(cover);
        lockedBack = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() {
                activity.moveTaskToBack(true);
            }
        };
        activity.getOnBackPressedDispatcher().addCallback(activity, lockedBack);

        prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
            new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    finishAuthentication(null);
                }

                @Override
                public void onAuthenticationError(int errorCode, CharSequence errorText) {
                    finishAuthentication(errorText.toString());
                }
            });
        applySetting();
        updateCover();
    }

    boolean isEnabled() {
        return enabled;
    }

    void changeSetting(boolean nextEnabled, PluginCall call) {
        if (!foreground || locked || authenticating) {
            call.reject("请先完成当前验证");
            return;
        }
        if (nextEnabled == enabled) {
            call.resolve(new JSObject().put("enabled", enabled));
            return;
        }
        settingsCall = call;
        requestedEnabled = nextEnabled;
        authenticate();
    }

    void resume() {
        boolean expired = pausedAt >= 0 && SystemClock.elapsedRealtime() - pausedAt >= LOCK_DELAY_MS;
        boolean needsPrompt = enabled && (pausedAt < 0 && locked || expired && !locked);
        foreground = true;
        if (enabled && expired) locked = true;
        pausedAt = -1;
        updateCover();
        if (needsPrompt) authenticate();
    }

    void pause() {
        foreground = false;
        pausedAt = SystemClock.elapsedRealtime();
        updateCover();
    }

    private void applySetting() {
        if (enabled) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    private void updateCover() {
        boolean show = enabled && (locked || !foreground);
        if (show && webView.getVisibility() == View.VISIBLE) {
            InputMethodManager keyboard = activity.getSystemService(InputMethodManager.class);
            if (keyboard != null) keyboard.hideSoftInputFromWindow(webView.getWindowToken(), 0);
        }
        webView.setVisibility(show ? View.INVISIBLE : View.VISIBLE);
        cover.setVisibility(show ? View.VISIBLE : View.GONE);
        unlockButton.setEnabled(locked && !authenticating);
        lockedBack.setEnabled(locked);
    }

    private void authenticate() {
        if (authenticating || !foreground) return;
        KeyguardManager keyguard = activity.getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isDeviceSecure()) {
            finishAuthentication(activity.getString(R.string.app_lock_setup));
            return;
        }
        authenticating = true;
        message.setText(R.string.app_lock_description);
        updateCover();
        try {
            prompt.authenticate(new BiometricPrompt.PromptInfo.Builder()
                .setTitle(activity.getString(R.string.app_lock_prompt))
                .setSubtitle(activity.getString(R.string.app_lock_description))
                .setAllowedAuthenticators(AUTHENTICATORS)
                .build());
        } catch (IllegalStateException error) {
            finishAuthentication(activity.getString(R.string.app_lock_retry));
        }
    }

    private void finishAuthentication(String error) {
        authenticating = false;
        PluginCall call = settingsCall;
        settingsCall = null;
        if (error == null && call != null) {
            if (preferences.edit().putBoolean(ENABLED, requestedEnabled).commit()) {
                enabled = requestedEnabled;
                locked = false;
                applySetting();
            } else {
                error = activity.getString(R.string.app_lock_save_error);
            }
        } else if (error == null) {
            locked = false;
            if (!foreground) pausedAt = SystemClock.elapsedRealtime();
        }
        if (call != null) {
            if (error == null) call.resolve(new JSObject().put("enabled", enabled));
            else call.reject(error);
        } else if (error != null) {
            message.setText(error);
        }
        updateCover();
    }
}
