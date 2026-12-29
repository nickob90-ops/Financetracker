package com.financetracker.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/** Payment notifications waiting for the app to pick up. Kept on the phone only. */
final class PayStore {
    private static final String PREFS = "payments";
    private static final String KEY = "queue";
    private static final int MAX = 300;

    private PayStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized void add(Context c, String id, long time, String pkg, String text) {
        try {
            JSONArray q = new JSONArray(prefs(c).getString(KEY, "[]"));
            for (int i = 0; i < q.length(); i++) {
                if (id.equals(q.getJSONObject(i).optString("id"))) return;
            }
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("t", time);
            o.put("pkg", pkg);
            o.put("text", text);
            q.put(o);
            while (q.length() > MAX) q.remove(0);
            prefs(c).edit().putString(KEY, q.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    static synchronized String peek(Context c) {
        return prefs(c).getString(KEY, "[]");
    }

    /** Remove the entries the app has taken. */
    static synchronized void ack(Context c, String idsJson) {
        try {
            JSONArray ids = new JSONArray(idsJson);
            Set<String> done = new HashSet<>();
            for (int i = 0; i < ids.length(); i++) done.add(ids.getString(i));
            JSONArray q = new JSONArray(prefs(c).getString(KEY, "[]"));
            JSONArray keep = new JSONArray();
            for (int i = 0; i < q.length(); i++) {
                JSONObject o = q.getJSONObject(i);
                if (!done.contains(o.optString("id"))) keep.put(o);
            }
            prefs(c).edit().putString(KEY, keep.toString()).apply();
        } catch (Exception ignored) {
        }
    }
}
