package com.echonotes.app;

import android.content.Intent;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.Ndef;
import android.nfc.tech.NdefFormatable;
import android.os.Bundle;
import android.os.Parcelable;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

@CapacitorPlugin(name = "Nfc")
public class NfcPlugin extends Plugin implements NfcAdapter.ReaderCallback {

    private static final String MIME = "application/vnd.echonotes.note";
    private static final int[] FORMAT_SIZES = {880, 490, 130}; // etiquetas sin formatear: capacidad desconocida

    private static class NoteException extends Exception {
        final String code;
        NoteException(String code) { super(code); this.code = code; }
    }

    private NfcAdapter adapter;
    private PluginCall pending;
    private String mode = "";
    private String wId = "", wTitle = "", wText = "";
    private boolean readerOn = false;

    @Override
    public void load() {
        adapter = NfcAdapter.getDefaultAdapter(getContext());
        handleIntent(getActivity().getIntent()); // la app se abrió al acercar una etiqueta
    }

    // ---------- Métodos para JS ----------
    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject out = new JSObject();
        out.put("available", adapter != null);
        out.put("enabled", adapter != null && adapter.isEnabled());
        call.resolve(out);
    }

    @PluginMethod
    public void write(PluginCall call) {
        if (!ready(call)) return;
        wId = call.getString("id", "");
        wTitle = call.getString("title", "");
        wText = call.getString("text", "");
        begin(call, "write");
    }

    @PluginMethod
    public void read(PluginCall call) {
        if (!ready(call)) return;
        begin(call, "read");
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelPending();
        call.resolve();
    }

    private boolean ready(PluginCall call) {
        if (adapter == null) { call.reject("No NFC", "no_nfc"); return false; }
        if (!adapter.isEnabled()) { call.reject("NFC is off", "disabled"); return false; }
        return true;
    }

    private void begin(PluginCall call, String newMode) {
        cancelPending();
        synchronized (this) { pending = call; mode = newMode; }
        startReader();
    }

    private void cancelPending() {
        PluginCall old;
        synchronized (this) { old = pending; pending = null; }
        if (old != null) old.reject("Cancelled", "cancelled");
        stopReader();
    }

    private synchronized void finish(PluginCall call) {
        if (pending == call) pending = null;
        stopReader();
    }

    // ---------- Modo lector (la app recibe las etiquetas mientras espera) ----------
    private void startReader() {
        getActivity().runOnUiThread(() -> {
            if (adapter == null || readerOn) return;
            Bundle extras = new Bundle();
            extras.putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 250);
            adapter.enableReaderMode(getActivity(), this,
                NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B
                    | NfcAdapter.FLAG_READER_NFC_F | NfcAdapter.FLAG_READER_NFC_V, extras);
            readerOn = true;
        });
    }

    private void stopReader() {
        getActivity().runOnUiThread(() -> {
            if (adapter == null || !readerOn) return;
            try { adapter.disableReaderMode(getActivity()); } catch (Exception ignored) { }
            readerOn = false;
        });
    }

    @Override
    protected void handleOnPause() { stopReader(); }

    @Override
    protected void handleOnResume() {
        boolean waiting;
        synchronized (this) { waiting = pending != null; }
        if (waiting) startReader();
    }

    @Override
    public void onTagDiscovered(Tag tag) {
        PluginCall call;
        String m;
        synchronized (this) { call = pending; m = mode; }
        if (call == null) return;
        try {
            JSObject out = "write".equals(m) ? doWrite(tag) : doRead(tag);
            finish(call);
            call.resolve(out);
        } catch (NoteException e) {
            finish(call);
            call.reject("NFC error: " + e.code, e.code);
        } catch (Exception e) {
            finish(call); // normalmente: se apartó el móvil antes de terminar
            call.reject("NFC error: " + e.getMessage(), "tag_lost");
        }
    }

    // ---------- Escribir ----------
    private byte[] payloadBytes(String title, String text) throws Exception {
        JSONObject o = new JSONObject();
        o.put("v", 1);
        o.put("i", wId);
        o.put("t", title);
        o.put("x", text);
        return o.toString().getBytes(StandardCharsets.UTF_8);
    }

    private NdefMessage message(String title, String text) throws Exception {
        return new NdefMessage(NdefRecord.createMime(MIME, payloadBytes(title, text)));
    }

    private static int cut(String s, int codePoints) { return s.offsetByCodePoints(0, codePoints); }

    /** Mensaje que cabe en max bytes: recorta el texto (sin partir caracteres) si hace falta. */
    private Object[] fit(int max) throws Exception {
        String title = wTitle.codePointCount(0, wTitle.length()) > 60 ? wTitle.substring(0, cut(wTitle, 60)) : wTitle;
        if (message(title, "").getByteArrayLength() > max) {
            title = "";
            if (message(title, "").getByteArrayLength() > max) throw new NoteException("too_big");
        }
        int total = wText.codePointCount(0, wText.length());
        int lo = 0, hi = total;
        while (lo < hi) {
            int mid = (lo + hi + 1) / 2;
            if (message(title, wText.substring(0, cut(wText, mid))).getByteArrayLength() <= max) lo = mid;
            else hi = mid - 1;
        }
        return new Object[]{message(title, wText.substring(0, cut(wText, lo))), lo < total};
    }

    private JSObject result(NdefMessage msg, int max, boolean truncated) {
        JSObject out = new JSObject();
        out.put("truncated", truncated);
        out.put("bytes", msg.getByteArrayLength());
        out.put("max", max);
        return out;
    }

    private JSObject doWrite(Tag tag) throws Exception {
        Ndef ndef = Ndef.get(tag);
        if (ndef != null) {
            ndef.connect();
            try {
                if (!ndef.isWritable()) throw new NoteException("read_only");
                int max = ndef.getMaxSize();
                Object[] r = fit(max);
                NdefMessage msg = (NdefMessage) r[0];
                ndef.writeNdefMessage(msg);
                return result(msg, max, (boolean) r[1]);
            } finally {
                try { ndef.close(); } catch (Exception ignored) { }
            }
        }

        NdefFormatable formatable = NdefFormatable.get(tag);
        if (formatable == null) throw new NoteException("unsupported");
        formatable.connect();
        try {
            IOException last = null;
            for (int max : FORMAT_SIZES) {
                try {
                    Object[] r = fit(max);
                    NdefMessage msg = (NdefMessage) r[0];
                    formatable.format(msg);
                    return result(msg, max, (boolean) r[1]);
                } catch (IOException e) {
                    last = e; // no cabe en esa capacidad: se prueba con una menor
                }
            }
            throw last != null ? last : new NoteException("too_big");
        } finally {
            try { formatable.close(); } catch (Exception ignored) { }
        }
    }

    // ---------- Leer ----------
    private static String noteFrom(NdefMessage message) {
        if (message == null) return null;
        for (NdefRecord rec : message.getRecords()) {
            if (rec.getTnf() == NdefRecord.TNF_MIME_MEDIA
                && MIME.equals(new String(rec.getType(), StandardCharsets.US_ASCII))) {
                return new String(rec.getPayload(), StandardCharsets.UTF_8);
            }
        }
        return null;
    }

    private JSObject doRead(Tag tag) throws Exception {
        Ndef ndef = Ndef.get(tag);
        if (ndef == null) throw new NoteException("no_note");
        NdefMessage message;
        ndef.connect();
        try {
            message = ndef.getNdefMessage();
        } finally {
            try { ndef.close(); } catch (Exception ignored) { }
        }
        String payload = noteFrom(message);
        if (payload == null) throw new NoteException("no_note");
        JSObject out = new JSObject();
        out.put("payload", payload);
        return out;
    }

    // ---------- La app se abre (o ya estaba abierta) al acercar una etiqueta ----------
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIntent(intent);
    }

    @SuppressWarnings("deprecation")
    private void handleIntent(Intent intent) {
        if (intent == null || !NfcAdapter.ACTION_NDEF_DISCOVERED.equals(intent.getAction())) return;
        Parcelable[] raw = intent.getParcelableArrayExtra(NfcAdapter.EXTRA_NDEF_MESSAGES);
        intent.setAction(Intent.ACTION_MAIN); // para no procesarlo dos veces
        if (raw == null || raw.length == 0) return;
        String payload = noteFrom((NdefMessage) raw[0]);
        if (payload == null) return;
        JSObject data = new JSObject();
        data.put("payload", payload);
        // retainUntilConsumed: si la web aún no escucha (arranque en frío), se entrega al empezar
        notifyListeners("tag", data, true);
    }
}