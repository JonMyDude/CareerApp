package com.jon.careerapp;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** `Widget.refresh()` in androidApi.ts: redraws the streak widget after a new streak was saved. */
@CapacitorPlugin(name = "Widget")
public class WidgetPlugin extends Plugin {

    @PluginMethod
    public void refresh(PluginCall call) {
        StreakWidget.updateAll(getContext());
        call.resolve();
    }
}
