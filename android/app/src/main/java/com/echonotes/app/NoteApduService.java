package com.echonotes.app;

import android.nfc.cardemulation.HostApduService;
import android.os.Bundle;

public class NoteApduService extends HostApduService {

    static final byte[] AID = {
        (byte) 0xF0, 0x45, 0x43, 0x48, 0x4F, 0x4E, 0x4F, 0x54, 0x45 // F0 + "ECHONOTE"
    };
    private static final int CHUNK = 240;
    private static final byte[] NOT_FOUND = {0x6A, (byte) 0x82};
    private static final byte[] BAD_OFFSET = {0x6B, 0x00};
    private static final byte[] UNKNOWN = {0x6D, 0x00};

    // La nota que se está enviando (null = no se envía nada) y qué hacer al servir el último trozo
    static volatile byte[] payload;
    static volatile Runnable onComplete;

    @Override
    public byte[] processCommandApdu(byte[] apdu, Bundle extras) {
        byte[] data = payload;
        if (data == null || apdu == null || apdu.length < 4) return NOT_FOUND;

        // SELECT por AID: responde con la longitud total (4 bytes)
        if (apdu[0] == 0x00 && apdu[1] == (byte) 0xA4 && apdu[2] == 0x04) {
            int lc = apdu.length > 4 ? apdu[4] & 0xFF : 0;
            if (lc != AID.length || apdu.length < 5 + lc) return NOT_FOUND;
            for (int i = 0; i < lc; i++) {
                if (apdu[5 + i] != AID[i]) return NOT_FOUND;
            }
            int n = data.length;
            return new byte[]{
                (byte) (n >>> 24), (byte) (n >>> 16), (byte) (n >>> 8), (byte) n,
                (byte) 0x90, 0x00
            };
        }

        // LEER: 80 B0 <offset alto> <offset bajo> <Le>
        if (apdu[0] == (byte) 0x80 && apdu[1] == (byte) 0xB0) {
            int offset = ((apdu[2] & 0xFF) << 8) | (apdu[3] & 0xFF);
            int le = apdu.length > 4 ? apdu[4] & 0xFF : 0;
            if (le == 0) le = CHUNK;
            if (offset >= data.length) return BAD_OFFSET;

            int len = Math.min(Math.min(le, CHUNK), data.length - offset);
            byte[] out = new byte[len + 2];
            System.arraycopy(data, offset, out, 0, len);
            out[len] = (byte) 0x90;
            out[len + 1] = 0x00;

            if (offset + len >= data.length) {
                Runnable done = onComplete;
                if (done != null) done.run();
            }
            return out;
        }
        return UNKNOWN;
    }

    @Override
    public void onDeactivated(int reason) { }
}
