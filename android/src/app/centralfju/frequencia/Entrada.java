package app.centralfju.frequencia;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.Token;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

import com.google.androidbrowserhelper.trusted.SharedPreferencesTokenStore;

import java.util.List;

/** Abre o site em tela cheia pelo navegador do aparelho. O app sempre mostra a versão atual do site. */
public class Entrada extends Activity {
    private static final Uri SITE = Uri.parse("https://frequencia-central-fju.vercel.app/");
    private static final String CHROME = "com.android.chrome";
    private static final String TELA_CHEIA = "androidx.browser.trusted.category.TrustedWebActivities";

    private CustomTabsServiceConnection conexao;
    private boolean abriu;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        if (estado != null) {
            // O Android recriou esta tela depois que o site já tinha sido aberto
            finish();
            return;
        }
        final String navegador = navegadorComTelaCheia();
        if (navegador == null) {
            abrirNoNavegador();
            return;
        }
        CustomTabsServiceConnection nova = new CustomTabsServiceConnection() {
            @Override
            public void onCustomTabsServiceConnected(ComponentName nome, CustomTabsClient cliente) {
                if (abriu || isFinishing()) return;
                cliente.warmup(0);
                CustomTabsSession sessao = cliente.newSession(null);
                if (sessao == null) {
                    abrirNoNavegador();
                    return;
                }
                CustomTabColorSchemeParams cores = new CustomTabColorSchemeParams.Builder()
                        .setToolbarColor(0xFFFFFFFF)
                        .setNavigationBarColor(0xFFFFFFFF)
                        .build();
                try {
                    new TrustedWebActivityIntentBuilder(SITE)
                            .setDefaultColorSchemeParams(cores)
                            .build(sessao)
                            .launchTrustedWebActivity(Entrada.this);
                    abriu = true;
                    // Autoriza só este navegador a mostrar notificações pelo app
                    new SharedPreferencesTokenStore(Entrada.this).store(Token.create(navegador, getPackageManager()));
                } catch (ActivityNotFoundException e) {
                    abrirNoNavegador();
                }
            }

            @Override
            public void onServiceDisconnected(ComponentName nome) {
                // Nada a fazer: o site já está aberto no navegador
            }
        };
        if (CustomTabsClient.bindCustomTabsService(this, navegador, nova)) conexao = nova;
        else abrirNoNavegador();
    }

    /** Quem fecha o site volta para cá: encerra o app em vez de mostrar uma tela vazia. */
    @Override
    protected void onRestart() {
        super.onRestart();
        if (abriu) finish();
    }

    @Override
    protected void onDestroy() {
        if (conexao != null) unbindService(conexao);
        conexao = null;
        super.onDestroy();
    }

    /** Navegador padrão, se souber abrir em tela cheia; senão o Chrome; senão o primeiro que souber. */
    private String navegadorComTelaCheia() {
        PackageManager pm = getPackageManager();
        Intent servico = new Intent("android.support.customtabs.action.CustomTabsService").addCategory(TELA_CHEIA);
        List<ResolveInfo> opcoes = pm.queryIntentServices(servico, PackageManager.GET_RESOLVED_FILTER);
        ResolveInfo padrao = pm.resolveActivity(new Intent(Intent.ACTION_VIEW, SITE), PackageManager.MATCH_DEFAULT_ONLY);
        String escolhido = null;
        for (ResolveInfo opcao : opcoes) {
            String pacote = opcao.serviceInfo.packageName;
            if (padrao != null && pacote.equals(padrao.activityInfo.packageName)) return pacote;
            if (escolhido == null || CHROME.equals(pacote)) escolhido = pacote;
        }
        return escolhido;
    }

    private void abrirNoNavegador() {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, SITE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Instale um navegador, como o Chrome, para usar o app.", Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
