package app.sapazana.celular;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/** Existe só durante a chamada: sem ele, o Android corta o microfone com a tela bloqueada. */
public class ChamadaService extends Service {
    private static final String CANAL = "chamada";
    private PowerManager.WakeLock acordado;

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CANAL, getString(R.string.chamada_canal), NotificationManager.IMPORTANCE_LOW));
        Notification aviso = new Notification.Builder(this, CANAL)
                .setSmallIcon(R.drawable.ic_chamada)
                .setContentTitle(getString(R.string.nome))
                .setContentText(getString(R.string.chamada_aviso))
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE))
                .setOngoing(true)
                .build();
        int tipo = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
        // O tipo "microfone" só é aceito com a permissão já dada.
        if (Build.VERSION.SDK_INT >= 30 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
            tipo |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
        try {
            startForeground(1, aviso, tipo);
        } catch (RuntimeException recusado) {
            // Pedido com o app já no fundo: a chamada segue enquanto o sistema deixar.
        }
        if (acordado == null) {
            acordado = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sapazana:chamada");
            acordado.acquire();
        }
        return START_NOT_STICKY;
    }

    /** Arrastar o app para fora dos recentes encerra a chamada. */
    @Override
    public void onTaskRemoved(Intent intent) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (acordado != null) acordado.release();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
