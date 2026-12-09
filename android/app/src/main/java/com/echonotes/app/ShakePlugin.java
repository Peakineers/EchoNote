package com.echonotes.app;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Shake")
public class ShakePlugin extends Plugin implements SensorEventListener {

    private SensorManager manager;
    private Sensor sensor;
    private boolean wanted = false;
    private boolean registered = false;

    private boolean ensureSensor() {
        if (sensor != null) return true;
        manager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (manager != null) sensor = manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        return sensor != null;
    }

    private void register() {
        if (registered || !ensureSensor()) return;
        manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME);
        registered = true;
    }

    private void unregister() {
        if (!registered) return;
        manager.unregisterListener(this);
        registered = false;
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!ensureSensor()) { call.reject("No accelerometer"); return; }
        wanted = true;
        register();
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        wanted = false;
        unregister();
        call.resolve();
    }

    @Override protected void handleOnPause() { unregister(); }
    @Override protected void handleOnResume() { if (wanted) register(); }

    @Override
public void onSensorChanged(SensorEvent event) {
    float x = event.values[0], y = event.values[1], z = event.values[2];
    double force = Math.abs(Math.sqrt(x * x + y * y + z * z) - 9.81);
    JSObject data = new JSObject();
    data.put("force", force);
    notifyListeners("motion", data);
}
    @Override public void onAccuracyChanged(Sensor s, int accuracy) { }
}