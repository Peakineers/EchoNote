package com.echonotes.app;

import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "NoteShare")
public class NoteSharePlugin extends Plugin implements NfcAdapter.ReaderCallback {

    private static final int MAX_BYTES = 30000; // el desplazamiento del protocolo es de 16 bits
    private static final int CHUNK = 240;

    private static class ShareException extends Exception {
        final String code;
        ShareException(String code) { super(code); this.code = code; }
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private NfcAdapter adapter;
    private PluginCall pending;
    private String mode = "";
    private boolean readerOn = false;

    @Override
    public void load() {
        adapter = NfcAdapter.getDefaultAdapter(getContext());
    }

    // ---------- Métodos para JS ----------
    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject out = new JSObject();
        out.put("available", adapter != null);
        out.put("enabled", adapter != null && adapter.isEnabled());
        out.put("hce", getContext().getPackageManager().hasSystemFeature("android.hardware.nfc.hce"));
        call.resolve(out);
    }

    /** Prepara la nota y espera a que el otro móvil la lea entera. */
    @PluginMethod
    public void send(PluginCall call) {
        if (!ready(call)) return;
        byte[] bytes = call.getString("payload", "").getBytes(StandardCharsets.UTF_8);
        if (bytes.length == 0 || bytes.length > MAX_BYTES) {
            call.reject("Too big", "too_big");
            return;
        }
        cancelPending();
        synchronized (this) { pending = call; mode = "send"; }
        NoteApduService.payload = bytes;
        NoteApduService.onComplete = () -> {
            PluginCall done;
            synchronized (NoteSharePlugin.this) {
                done = "send".equals(mode) ? pending : null;
                pending = null;
            }
            if (done != null) {
                done.resolve();
                // Se deja un instante por si el lector repite el último trozo
                main.postDelayed(NoteSharePlugin::clearPayload, 1500);
            }
        };
    }

    /** Espera a que el otro móvil acerque su nota y la lee. */
    @PluginMethod
    public void receive(PluginCall call) {
        if (!ready(call)) return;
        cancelPending();
        synchronized (this) { pending = call; mode = "receive"; }
        startReader();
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

    private static void clearPayload() {
        NoteApduService.payload = null;
        NoteApduService.onComplete = null;
    }

    private void cancelPending() {
        PluginCall old;
        synchronized (this) { old = pending; pending = null; }
        clearPayload();
        stopReader();
        if (old != null) old.reject("Cancelled", "cancelled");
    }

    // ---------- Modo lector (el móvil que recibe) ----------
    private void startReader() {
        getActivity().runOnUiThread(() -> {
            if (adapter == null || readerOn) return;
            Bundle extras = new Bundle();
            extras.putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 250);
            adapter.enableReaderMode(getActivity(), this,
                NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B
                    | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK, extras);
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
        boolean receiving;
        synchronized (this) { receiving = pending != null && "receive".equals(mode); }
        if (receiving) startReader();
    }

    private static boolean ok(byte[] r) {
        return r != null && r.length >= 2 && r[r.length - 2] == (byte) 0x90 && r[r.length - 1] == 0x00;
    }

    @Override
    public void onTagDiscovered(Tag tag) {
        PluginCall call;
        synchronized (this) { call = "receive".equals(mode) ? pending : null; }
        if (call == null) return;

        IsoDep iso = IsoDep.get(tag);
        if (iso == null) return; // una etiqueta cualquiera: se sigue esperando
        try {
            iso.connect();
            iso.setTimeout(5000);

            byte[] select = new byte[6 + NoteApduService.AID.length];
            select[0] = 0x00; select[1] = (byte) 0xA4; select[2] = 0x04; select[3] = 0x00;
            select[4] = (byte) NoteApduService.AID.length;
            System.arraycopy(NoteApduService.AID, 0, select, 5, NoteApduService.AID.length);
            select[select.length - 1] = 0x00;

            byte[] r = iso.transceive(select);
            if (!ok(r) || r.length != 6) throw new ShareException("not_echonotes");
            int total = ((r[0] & 0xFF) << 24) | ((r[1] & 0xFF) << 16) | ((r[2] & 0xFF) << 8) | (r[3] & 0xFF);
            if (total <= 0 || total > MAX_BYTES) throw new ShareException("too_big");

            ByteArrayOutputStream out = new ByteArrayOutputStream(total);
            int offset = 0;
            while (offset < total) {
                int le = Math.min(CHUNK, total - offset);
                byte[] cmd = {(byte) 0x80, (byte) 0xB0, (byte) (offset >> 8), (byte) offset, (byte) le};
                r = iso.transceive(cmd);
                if (!ok(r) || r.length <= 2) throw new ShareException("tag_lost");
                out.write(r, 0, r.length - 2);
                offset += r.length - 2;
            }

            JSObject res = new JSObject();
            res.put("payload", new String(out.toByteArray(), StandardCharsets.UTF_8));
            finish(call);
            call.resolve(res);
        } catch (ShareException e) {
            if ("not_echonotes".equals(e.code)) return; // otro tipo de tarjeta: se sigue esperando
            finish(call);
            call.reject("Share error: " + e.code, e.code);
        } catch (Exception e) {
            finish(call); // normalmente: se apartó el móvil antes de terminar
            call.reject("Share error: " + e.getMessage(), "tag_lost");
        } finally {
            try { iso.close(); } catch (Exception ignored) { }
        }
    }

    private synchronized void finish(PluginCall call) {
        if (pending == call) pending = null;
        stopReader();
    }
}