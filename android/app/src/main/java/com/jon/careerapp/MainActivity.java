package com.jon.careerapp;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugin (redraws the streak widget). It must be registered before the bridge starts.
        registerPlugin(WidgetPlugin.class);
        super.onCreate(savedInstanceState);

        // Back closes the page's overlays first — the calculator, the fullscreen board.
        // Each holds a history entry while open (src/renderer/src/lib/backButton.ts);
        // with none open, Back leaves the app as before.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge().getWebView();
                if (webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
