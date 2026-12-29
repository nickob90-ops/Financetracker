package com.financetracker.app;

import android.app.Notification;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Android hands every notification to a listener like this one, but it only keeps
 * notifications from the Nationwide app that mention an amount in pounds. Everything
 * else is ignored and nothing is sent anywhere.
 */
public class PayListener extends NotificationListenerService {

    static boolean isBankApp(PackageManager pm, String pkg) {
        if (pkg == null) return false;
        if (pkg.toLowerCase().contains("nationwide")) return true;
        try {
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(ai);
            return label != null && label.toString().toLowerCase().contains("nationwide");
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            String pkg = sbn.getPackageName();
            if (getPackageName().equals(pkg) || !isBankApp(getPackageManager(), pkg)) return;
            Notification n = sbn.getNotification();
            if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            Bundle ex = n.extras;
            CharSequence title = ex.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence text = ex.getCharSequence(Notification.EXTRA_BIG_TEXT);
            if (text == null) text = ex.getCharSequence(Notification.EXTRA_TEXT);
            StringBuilder all = new StringBuilder();
            if (title != null) all.append(title).append('\n');
            if (text != null) all.append(text);
            CharSequence[] lines = ex.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            if (lines != null) for (CharSequence l : lines) if (l != null) all.append('\n').append(l);
            String s = all.toString().trim();
            if (!s.contains("£")) return;
            PayStore.add(this, sbn.getKey() + "|" + sbn.getPostTime(), sbn.getPostTime(), pkg, s);
        } catch (Exception ignored) {
        }
    }
}
