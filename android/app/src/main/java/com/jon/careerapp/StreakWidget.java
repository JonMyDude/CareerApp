package com.jon.careerapp;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;
import org.json.JSONObject;

/**
 * The home-screen quiz streak: a flame and the days in a row with a 5-question quiz.
 *
 * androidApi.ts saves the streak under "widgetStreak" in Preferences whenever it
 * reads the quiz stats, then calls WidgetPlugin.refresh(). The half-hourly update
 * (streak_widget_info.xml) catches midnight, when a lit flame turns grey and a
 * grey one drops to 0.
 */
public class StreakWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        manager.updateAppWidget(ids, render(context));
    }

    /** Redraws every placed copy; nothing to do when none is on the home screen. */
    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, StreakWidget.class));
        if (ids.length > 0) manager.updateAppWidget(ids, render(context));
    }

    private static RemoteViews render(Context context) {
        // Where @capacitor/preferences keeps its values.
        SharedPreferences prefs = context.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
        int streak = 0;
        String lastQuizDay = null;
        try {
            JSONObject saved = new JSONObject(prefs.getString("widgetStreak", "{}"));
            streak = saved.optInt("current", 0);
            if (!saved.isNull("lastQuizDay")) lastQuizDay = saved.optString("lastQuizDay");
        } catch (Exception unreadable) {
            // Nothing saved yet: no streak.
        }

        // Lit once today's quiz is done. Grey while the streak still only needs
        // today; older than yesterday, it has broken since it was saved.
        boolean lit = day(0).equals(lastQuizDay);
        if (!lit && !day(-1).equals(lastQuizDay)) streak = 0;

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_streak);
        views.setImageViewResource(R.id.widget_flame, lit ? R.drawable.widget_flame : R.drawable.widget_flame_off);
        views.setTextViewText(R.id.widget_count, String.valueOf(streak));
        views.setTextColor(R.id.widget_count, lit ? 0xFFFFFFFF : 0xFF9AA3B0);

        // Opens the app as its launcher icon would.
        Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (open != null) {
            views.setOnClickPendingIntent(
                R.id.widget_root,
                PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)
            );
        }
        return views;
    }

    /** A local day as the app writes it ("2026-10-07"), `offset` days from today. */
    private static String day(int offset) {
        Calendar calendar = Calendar.getInstance();
        calendar.add(Calendar.DAY_OF_YEAR, offset);
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(calendar.getTime());
    }
}
