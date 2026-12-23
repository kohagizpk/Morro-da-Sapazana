package app.sapazana.celular;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/** Abre a versão web (a mesma do computador) e liga as partes que só o Android tem. */
public class MainActivity extends Activity {
    private static final int PEDIDO_ARQUIVO = 1;
    private static final int PEDIDO_PERMISSAO = 2;
    private static final Uri SITE = Uri.parse(BuildConfig.SITE);
    private static final String ORIGEM = SITE.getScheme() + "://" + SITE.getAuthority();

    private FrameLayout raiz;
    private WebView web;
    private View semConexao;
    private View telaCheia;
    private WebChromeClient.CustomViewCallback aoSairDaTelaCheia;
    private ValueCallback<Uri[]> arquivoPedido;
    private PermissionRequest permissaoPedida;
    // Nome e tipo chegam antes dos dados do arquivo.
    private JSONObject arquivoASalvar;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(getColor(R.color.fundo));
        // A página fica entre as barras do sistema e acima do teclado.
        if (Build.VERSION.SDK_INT >= 30) {
            raiz.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets borda = telaCheia != null ? android.graphics.Insets.NONE : insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(borda.left, borda.top, borda.right, borda.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(raiz);
        criarPagina();
    }

    private void criarPagina() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.fundo));
        WebSettings ajustes = web.getSettings();
        ajustes.setJavaScriptEnabled(true);
        ajustes.setDomStorageEnabled(true);
        // As vozes da chamada tocam sem um toque antes.
        ajustes.setMediaPlaybackRequiresUserGesture(false);
        ajustes.setAllowFileAccess(false);
        ajustes.setAllowContentAccess(false);
        web.setWebViewClient(new Navegacao());
        web.setWebChromeClient(new Recursos());
        // Só a nossa página fala com o app, nunca um quadro de fora (YouTube, SoundCloud).
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "sapazanaCelular", Set.of(ORIGEM), (v, mensagem, origem, principal, resposta) -> {
                if (principal) receber(mensagem);
            });
        }
        raiz.addView(web, 0);
        web.loadUrl(BuildConfig.SITE);
    }

    // ── Pedidos da página (apps/desktop/src/nativo.ts) ─────────────────────

    private void receber(WebMessageCompat mensagem) {
        if (mensagem.getType() == WebMessageCompat.TYPE_ARRAY_BUFFER) {
            JSONObject arquivo = arquivoASalvar;
            arquivoASalvar = null;
            if (arquivo != null) salvar(arquivo.optString("nome", "arquivo"), arquivo.optString("mime"), mensagem.getArrayBuffer());
            return;
        }
        try {
            JSONObject pedido = new JSONObject(String.valueOf(mensagem.getData()));
            switch (pedido.optString("tipo")) {
                case "chamada" -> manterChamada(pedido.optBoolean("ativa"));
                case "salvar" -> arquivoASalvar = pedido;
                default -> { }
            }
        } catch (JSONException invalido) {
            // Mensagem de uma versão do site que este app não conhece.
        }
    }

    private void manterChamada(boolean ativa) {
        Intent servico = new Intent(this, ChamadaService.class);
        if (!ativa) {
            stopService(servico);
            return;
        }
        try {
            startService(servico);
        } catch (IllegalStateException noFundo) {
            // O Android não deixa começar com o app no fundo.
        }
    }

    private void salvar(String nome, String mime, byte[] dados) {
        new Thread(() -> {
            ContentValues ficha = new ContentValues();
            ficha.put(MediaStore.Downloads.DISPLAY_NAME, nome);
            ficha.put(MediaStore.Downloads.MIME_TYPE, mime.isEmpty() ? "application/octet-stream" : mime);
            Uri destino = null;
            boolean salvou = false;
            try {
                destino = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ficha);
                if (destino != null) {
                    try (OutputStream saida = getContentResolver().openOutputStream(destino)) {
                        if (saida != null) {
                            saida.write(dados);
                            salvou = true;
                        }
                    }
                }
            } catch (IOException | RuntimeException falhou) {
                salvou = false;
            }
            if (!salvou && destino != null) getContentResolver().delete(destino, null, null);
            String aviso = salvou ? getString(R.string.salvo, nome) : getString(R.string.nao_salvo);
            runOnUiThread(() -> Toast.makeText(this, aviso, Toast.LENGTH_LONG).show());
        }).start();
    }

    private void abrirFora(Uri endereco) {
        if (!"https".equals(endereco.getScheme()) && !"http".equals(endereco.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, endereco).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException semNavegador) {
            Toast.makeText(this, R.string.sem_app, Toast.LENGTH_LONG).show();
        }
    }

    private class Navegacao extends WebViewClient {
        private boolean falhou;

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
            Uri endereco = pedido.getUrl();
            if (!pedido.isForMainFrame()) return false;
            if (ORIGEM.equals(endereco.getScheme() + "://" + endereco.getAuthority())) return false;
            abrirFora(endereco);
            return true;
        }

        @Override
        public void onPageStarted(WebView v, String url, Bitmap icone) {
            falhou = false;
            // Página recarregada: a chamada de antes acabou.
            manterChamada(false);
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (!falhou && semConexao != null) {
                raiz.removeView(semConexao);
                semConexao = null;
            }
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest pedido, WebResourceError erro) {
            if (!pedido.isForMainFrame()) return;
            falhou = true;
            mostrarSemConexao();
        }

        /** O sistema encerrou a página (pouca memória): abre de novo em vez de fechar o app. */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detalhe) {
            manterChamada(false);
            raiz.removeView(v);
            v.destroy();
            criarPagina();
            return true;
        }
    }

    private void mostrarSemConexao() {
        if (semConexao != null) return;
        LinearLayout caixa = new LinearLayout(this);
        caixa.setOrientation(LinearLayout.VERTICAL);
        caixa.setGravity(Gravity.CENTER);
        caixa.setBackgroundColor(getColor(R.color.fundo));
        caixa.setClickable(true);
        TextView texto = new TextView(this);
        texto.setText(R.string.sem_conexao);
        texto.setTextSize(18);
        texto.setGravity(Gravity.CENTER);
        Button botao = new Button(this);
        botao.setText(R.string.tentar);
        botao.setOnClickListener(b -> web.loadUrl(BuildConfig.SITE));
        caixa.addView(texto);
        caixa.addView(botao, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        raiz.addView(caixa);
        semConexao = caixa;
    }

    // ── Microfone, câmera, arquivos e tela cheia ───────────────────────────

    private class Recursos extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest pedido) {
            Uri origem = pedido.getOrigin();
            if (!ORIGEM.equals(origem.getScheme() + "://" + origem.getAuthority())) {
                pedido.deny();
                return;
            }
            List<String> faltam = new ArrayList<>();
            for (String recurso : pedido.getResources()) {
                String permissao = permissaoDe(recurso);
                if (permissao != null && !permitido(permissao)) faltam.add(permissao);
            }
            if (faltam.isEmpty()) {
                responder(pedido);
                return;
            }
            // Na primeira vez do microfone, pede junto o fone Bluetooth e o aviso de chamada.
            if (faltam.contains(Manifest.permission.RECORD_AUDIO)) {
                if (Build.VERSION.SDK_INT >= 31) faltam.add(Manifest.permission.BLUETOOTH_CONNECT);
                if (Build.VERSION.SDK_INT >= 33) faltam.add(Manifest.permission.POST_NOTIFICATIONS);
            }
            if (permissaoPedida != null) permissaoPedida.deny();
            permissaoPedida = pedido;
            requestPermissions(faltam.toArray(new String[0]), PEDIDO_PERMISSAO);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest pedido) {
            if (permissaoPedida == pedido) permissaoPedida = null;
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> aoEscolher, FileChooserParams opcoes) {
            if (arquivoPedido != null) arquivoPedido.onReceiveValue(null);
            arquivoPedido = aoEscolher;
            // O campo mistura tipos ("image/png") e extensões (".heic"): o Android só entende os tipos.
            String[] tipos = Arrays.stream(opcoes.getAcceptTypes()).filter(t -> t.contains("/")).toArray(String[]::new);
            Intent escolher = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            if (tipos.length > 0) escolher.putExtra(Intent.EXTRA_MIME_TYPES, tipos);
            try {
                startActivityForResult(escolher, PEDIDO_ARQUIVO);
            } catch (ActivityNotFoundException semApp) {
                arquivoPedido = null;
                Toast.makeText(MainActivity.this, R.string.sem_app, Toast.LENGTH_LONG).show();
                return false;
            }
            return true;
        }

        @Override
        public void onShowCustomView(View conteudo, CustomViewCallback aoSair) {
            if (telaCheia != null) {
                aoSair.onCustomViewHidden();
                return;
            }
            telaCheia = conteudo;
            aoSairDaTelaCheia = aoSair;
            conteudo.setBackgroundColor(Color.BLACK);
            raiz.addView(conteudo);
            // Live e vídeo acompanham o celular deitado, mesmo com a rotação travada.
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
            mostrarBarras(false);
        }

        @Override
        public void onHideCustomView() {
            sairDaTelaCheia();
        }
    }

    private void sairDaTelaCheia() {
        if (telaCheia == null) return;
        raiz.removeView(telaCheia);
        telaCheia = null;
        aoSairDaTelaCheia.onCustomViewHidden();
        aoSairDaTelaCheia = null;
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        mostrarBarras(true);
    }

    private void mostrarBarras(boolean mostrar) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController barras = getWindow().getInsetsController();
            if (barras == null) return;
            barras.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (mostrar) barras.show(WindowInsets.Type.systemBars());
            else barras.hide(WindowInsets.Type.systemBars());
            raiz.requestApplyInsets();
        } else {
            raiz.setSystemUiVisibility(mostrar ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    private boolean permitido(String permissao) {
        return checkSelfPermission(permissao) == PackageManager.PERMISSION_GRANTED;
    }

    private static String permissaoDe(String recurso) {
        return switch (recurso) {
            case PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO;
            case PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA;
            default -> null;
        };
    }

    /** Libera para a página só o que a pessoa permitiu no Android. */
    private void responder(PermissionRequest pedido) {
        String[] liberados = Arrays.stream(pedido.getResources())
                .filter(r -> permissaoDe(r) != null && permitido(permissaoDe(r)))
                .toArray(String[]::new);
        if (liberados.length > 0) pedido.grant(liberados);
        else pedido.deny();
    }

    @Override
    public void onRequestPermissionsResult(int codigo, String[] permissoes, int[] respostas) {
        if (codigo != PEDIDO_PERMISSAO || permissaoPedida == null) return;
        PermissionRequest pedido = permissaoPedida;
        permissaoPedida = null;
        responder(pedido);
    }

    @Override
    protected void onActivityResult(int codigo, int resultado, Intent dados) {
        if (codigo != PEDIDO_ARQUIVO || arquivoPedido == null) return;
        arquivoPedido.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultado, dados));
        arquivoPedido = null;
    }

    @Override
    public void onBackPressed() {
        if (telaCheia != null) {
            sairDaTelaCheia();
            return;
        }
        // A página fecha o que estiver aberto; na tela inicial, o app vai para o fundo sem encerrar a chamada.
        web.evaluateJavascript("!!(window.sapazanaVoltar && window.sapazanaVoltar())", voltou -> {
            if (!"true".equals(voltou)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onDestroy() {
        manterChamada(false);
        raiz.removeAllViews();
        web.destroy();
        super.onDestroy();
    }
}
