// Copyright [2026] [Banana.ch SA - Lugano Switzerland]
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
//
// @id = ch.banana.it.import.efattura.settings
// @api = 1.0
// @pubdate = 2026-11-30
// @publisher = Banana.ch SA
// @description = Impostazioni...
// @description.it = Impostazioni...
// @doctype = *
// @task = app.command
// @inputdatasource = none
// @timeout = -1

function exec(inData, options) {
    if (!Banana.document)
        return false;

    return settingsDialog();
}

/*
 * Metodo chiamato per aggiornare i parametri dell'estensione Importazione documenti fiscali italiani
*/
function settingsDialog() {
    var settings = new Settings(Banana.document);
    return settings.showDialog();
}

function Settings(banDocument) {
    this.banDocument = banDocument;
    if (this.banDocument === undefined)
        this.banDocument = Banana.document;

    this.ID_ERR_LICENSE_NOTVALID = "ID_ERR_LICENSE_NOTVALID";
    this.ID_ERR_VERSION_NOTSUPPORTED = "ID_ERR_VERSION_NOTSUPPORTED";
}

/* versione corrente dei parametri */
Settings.VERSION = "1.0";

/*
 * Valori predefiniti dei conti e dei codici IVA, proposti da initParam() alla
 * prima apertura e dal pulsante di ripristino del dialogo. L'utente li sostituisce
 * con i conti della propria contabilità. Sono definiti qui una volta sola, in modo
 * che initParam() e il dialogo delle impostazioni propongano sempre lo stesso valore.
*/
Settings.DEFAULT_VALUES = {
    "contoContropartitaAcquisti": '[ACQUISTI]',
    "contoContropartitaVendite": '[VENDITE]',
    "contoRitenuta": '[RITENUTE_ACCONTO]',
    "contoBollo": '[IMPOSTA_BOLLO]',
    "contoCassaPrevidenziale": '[CASSA_PREVIDENZIALE]',
    "contoArrotondamento": '[ARROTONDAMENTO]',
    "contoContanti": '[CONTANTI]',
    "contoPagamentiElettronici": '[PAGAMENTI_ELETTRONICI]',
    "contoContropartita": '[VENDITE]',
    "contoTicket": '[TICKET]',
    "contoSconti": '[SCONTI]',
    "contoNonRiscosso": '[NON_RISCOSSO]',
    "contoBeniInSospeso": '[ACCONTI]',
    "contoOmaggi": '[OMAGGI]',
    "codiceIvaVentilazione": '[COD_IVA_VENTILAZIONE]'
};


/*
 * Aggiunge un gruppo di parametri al dialogo.
 * I gruppi sono elementi non modificabili utilizzati
 * come contenitori per i parametri figli.
 */
Settings.prototype.addGroup = function (convertedParam, name, title, collapse, parentObject) {
    var group = {};

    group.name = name;
    group.title = title;
    group.type = 'string';
    group.value = '';
    group.editable = false;
    group.collapse = collapse === true;

    if (parentObject)
        group.parentObject = parentObject;

    // Il gruppo non corrisponde a un parametro da salvare.
    group.readValue = function () {};

    convertedParam.data.push(group);
    return group;
};


/*
 * Aggiunge un parametro all'elenco mostrato nel dialogo.
 *
 * parentObject: nome del gruppo di appartenenza
 * tooltip: descrizione visualizzata al passaggio del mouse
 */
Settings.prototype.addParam = function (
    convertedParam,
    param,
    name,
    title,
    type,
    defaultValue,
    parentObject,
    tooltip
) {
    var currentParam = {};

    currentParam.name = name;
    currentParam.title = title;
    currentParam.type = type;

    if (parentObject) {
        currentParam.parentObject = parentObject;
    }

    if (tooltip) {
        currentParam.tooltip = tooltip;
    }

    // Utilizza il valore salvato oppure quello predefinito.
    var value = param[name];

    if (value === undefined || value === null) {
        value = defaultValue === undefined ? '' : defaultValue;
    }

    if (type === 'bool') {
        currentParam.value = (
            value === true ||
            value === 'true' ||
            value === 1
        );
    }
    else {
        currentParam.value = value;
    }

    if (defaultValue !== undefined) {
        currentParam.defaultvalue = defaultValue;
    }

    currentParam.readValue = function () {
        param[name] = this.value;
    };

    convertedParam.data.push(currentParam);
    return currentParam;
}


/*
 * Converte i parametri per il PropertyEditor.
 */

/*
 * Converte i parametri per il PropertyEditor.
 * I campi comuni restano visibili; quelli per casi particolari sono
 * disponibili nei sottogruppi chiusi inizialmente.
 */

Settings.prototype.convertParam = function (param) {

    var convertedParam = { version: '1.0', data: [] };

    // Propone i gruppi definiti nei dati base senza sovrascrivere quelli salvati.

    var accountingInfo = this.loadAccountingInfo();

    if (!param.gruppoClienti)
        param.gruppoClienti = accountingInfo.customersGroup || '';
    if (!param.gruppoFornitori)
        param.gruppoFornitori = accountingInfo.suppliersGroup || '';

    // FATTURE ELETTRONICHE - impostazioni principali

    this.addGroup(
        convertedParam, 'fatture', 'Fatture elettroniche', false
    );

    // Conti clienti e fornitori - sottogruppo chiuso inizialmente

    this.addGroup(
        convertedParam, 'clientiFornitori', 'Conti clienti e fornitori', true, 'fatture'
    );

    this.addParam(
        convertedParam, param,
        'creaContiMancanti',
        'Crea clienti e fornitori mancanti',
        'bool',
        true,
        'clientiFornitori',
        'Crea automaticamente i conti clienti e fornitori '
        + 'che non sono ancora presenti nel piano dei conti.\n'
        + 'Se disattivato, le fatture di controparti non presenti '
        + 'non vengono importate.'
    );

    this.addParam(
        convertedParam, param,
        'numerazioneClienti',
        'Numerazione iniziale clienti',
        'number',
        '10000',
        'clientiFornitori',
        'Numero del primo conto cliente, usato solo quando '
        + 'non esiste ancora nessun cliente.\n'
        + 'In seguito i nuovi conti proseguono dal numero più alto.'
    );

    this.addParam(
        convertedParam, param,
        'numerazioneFornitori',
        'Numerazione iniziale fornitori',
        'number',
        '20000',
        'clientiFornitori',
        'Numero del primo conto fornitore, usato solo quando '
        + 'non esiste ancora nessun fornitore.\n'
        + 'In seguito i nuovi conti proseguono dal numero più alto.'
    );

    this.addParam(
        convertedParam, param,
        'gruppoClienti',
        'Gruppo clienti',
        'string',
        accountingInfo.customersGroup || '',
        'clientiFornitori',
        'Gruppo in cui inserire i nuovi conti clienti '
        + 'quando non ne esiste ancora nessuno.\n'
        + 'Se esistono già clienti, viene usato il loro gruppo.\n'
        + 'I clienti esistenti vengono cercati nel gruppo '
        + 'indicato nei dati base.'
    );

    this.addParam(
        convertedParam, param,
        'gruppoFornitori',
        'Gruppo fornitori',
        'string',
        accountingInfo.suppliersGroup || '',
        'clientiFornitori',
        'Gruppo in cui inserire i nuovi conti fornitori '
        + 'quando non ne esiste ancora nessuno.\n'
        + 'Se esistono già fornitori, viene usato il loro gruppo.\n'
        + 'I fornitori esistenti vengono cercati nel gruppo '
        + 'indicato nei dati base.'
    );

    this.addParam(
        convertedParam, param,
        'contoContropartitaAcquisti',
        'Contropartita acquisti',
        'string',
        Settings.DEFAULT_VALUES.contoContropartitaAcquisti,
        'fatture',
        'Conto di costo utilizzato come contropartita '
        + 'per le fatture di acquisto, se l\'associazione '
        + 'codici IVA non indica un conto specifico.'
    );

    this.addParam(
        convertedParam, param,
        'contoContropartitaVendite',
        'Contropartita vendite',
        'string',
        Settings.DEFAULT_VALUES.contoContropartitaVendite,
        'fatture',
        'Conto di ricavo utilizzato come contropartita '
        + 'per le fatture di vendita, se l\'associazione '
        + 'codici IVA non indica un conto specifico.'
    );

    this.addParam(
        convertedParam, param,
        'tabellaCodiciIvaFatture',
        'Associazione codici IVA',
        'multilinestring',
        '',
        'fatture',
        'Associa le aliquote e le nature IVA delle fatture elettroniche '
        + 'ai codici IVA di Banana. Un conto specifico è facoltativo;\n'
        + 'se manca viene utilizzata la contropartita predefinita.\n'
        + 'Le chiavi A identificano gli acquisti, le chiavi V le vendite.\n'
        + 'Formato: [Chiave]=CodiceIVA[,Conto]\n'
        + 'Esempi:\n'
        + '[A22.00]=B22,6000\n'
        + '[V4.00]=Z04\n'
        + '[V10.00]=Z10\n'
        + '[V22.00]=Z22,4100\n'
        + '[A0.00_N6.1]=B22-RC,6000'
    );

    // Fatture: casi speciali e configurazione facoltativa

    this.addGroup(
        convertedParam, 'avanzateFatture', 'Impostazioni aggiuntive', true, 'fatture'
    );

    this.addParam(
        convertedParam, param,
        'contoRitenuta',
        'Conto ritenute d\'acconto',
        'string',
        Settings.DEFAULT_VALUES.contoRitenuta,
        'avanzateFatture',
        'Conto utilizzato per contabilizzare '
        + 'le ritenute d\'acconto presenti nelle fatture.'
    );

    this.addParam(
        convertedParam, param,
        'contoBollo',
        'Conto imposta di bollo',
        'string',
        Settings.DEFAULT_VALUES.contoBollo,
        'avanzateFatture',
        'Conto utilizzato per gli importi relativi '
        + 'all\'imposta di bollo indicata nelle fatture.'
    );

    this.addParam(
        convertedParam, param,
        'contoCassaPrevidenziale',
        'Conto cassa previdenziale',
        'string',
        Settings.DEFAULT_VALUES.contoCassaPrevidenziale,
        'avanzateFatture',
        'Conto utilizzato per i contributi '
        + 'della cassa previdenziale presenti nelle fatture.'
    );

    this.addParam(
        convertedParam, param,
        'contoArrotondamento',
        'Conto differenze e arrotondamenti',
        'string',
        Settings.DEFAULT_VALUES.contoArrotondamento,
        'avanzateFatture',
        'Conto utilizzato per contabilizzare eventuali '
        + 'differenze e arrotondamenti.'
    );

    // CORRISPETTIVI TELEMATICI - impostazioni principali

    this.addGroup(
        convertedParam, 'corrispettivi', 'Corrispettivi telematici', false
    );

    this.addParam(
        convertedParam, param,
        'contoContanti',
        'Conto contanti',
        'string',
        Settings.DEFAULT_VALUES.contoContanti,
        'corrispettivi',
        'Conto utilizzato per gli incassi in contanti.'
    );

    this.addParam(
        convertedParam, param,
        'contoPagamentiElettronici',
        'Conto pagamenti elettronici',
        'string',
        Settings.DEFAULT_VALUES.contoPagamentiElettronici,
        'corrispettivi',
        'Conto utilizzato per gli incassi tramite '
        + 'carte di pagamento e altri strumenti elettronici.'
    );

    this.addParam(
        convertedParam, param,
        'contoContropartita',
        'Contropartita vendite',
        'string',
        Settings.DEFAULT_VALUES.contoContropartita,
        'corrispettivi',
        'Conto di ricavo utilizzato come contropartita '
        + 'per la registrazione dei corrispettivi, se l\'associazione '
        + 'codici IVA non indica un conto specifico.\n'
        + 'Utilizzato anche per i corrispettivi con ventilazione IVA.'
    );

    this.addParam(
        convertedParam, param,
        'tabellaCodiciIvaCorrispettivi',
        'Associazione codici IVA',
        'multilinestring',
        '',
        'corrispettivi',
        'Associa le aliquote e le nature IVA dei corrispettivi '
        + 'ai codici IVA di Banana. Un conto ricavi specifico è facoltativo;\n'
        + 'se manca viene utilizzata la contropartita vendite predefinita.\n'
        + 'Formato: [Chiave]=CodiceIVA[,Conto]\n'
        + 'Esempi:\n'
        + '[C4.00]=C04\n'
        + '[C10.00]=C10\n'
        + '[C22.00]=C22,4108'
    );

    // Corrispettivi: impostazioni usate solo in presenza di casi particolari

    this.addGroup(
        convertedParam, 'avanzateCorrispettivi', 'Impostazioni aggiuntive', true, 'corrispettivi'
    );

    this.addParam(
        convertedParam, param,
        'contoTicket',
        'Conto ticket e buoni pasto',
        'string',
        Settings.DEFAULT_VALUES.contoTicket,
        'avanzateCorrispettivi',
        'Conto utilizzato per i corrispettivi pagati '
        + 'con ticket e buoni fatturati a terzi.'
    );

    this.addParam(
        convertedParam, param,
        'contoNonRiscosso',
        'Conto corrispettivi non riscossi',
        'string',
        Settings.DEFAULT_VALUES.contoNonRiscosso,
        'avanzateCorrispettivi',
        'Conto utilizzato per la differenza tra ricavi e incassi '
        + 'dovuta ai corrispettivi non riscossi\n'
        + '(NonRiscossoServizi, NonRiscossoFatture, '
        + 'NonRiscossoDCRaSSN, TotaleDaFattureRT).'
    );

    this.addParam(
        convertedParam, param,
        'contoBeniInSospeso',
        'Conto acconti e beni in sospeso',
        'string',
        Settings.DEFAULT_VALUES.contoBeniInSospeso,
        'avanzateCorrispettivi',
        'Conto utilizzato per la differenza tra ricavi e incassi '
        + 'dovuta ai beni in sospeso (BeniInSospeso),\n'
        + 'cioè i corrispettivi incassati in acconto '
        + 'per beni non ancora consegnati.'
    );

    this.addParam(
        convertedParam, param,
        'contoSconti',
        'Conto sconti concessi',
        'string',
        Settings.DEFAULT_VALUES.contoSconti,
        'avanzateCorrispettivi',
        'Conto utilizzato per lo sconto applicato '
        + 'al pagamento (ScontoApagare).'
    );

    this.addParam(
        convertedParam, param,
        'contoOmaggi',
        'Conto omaggi',
        'string',
        Settings.DEFAULT_VALUES.contoOmaggi,
        'avanzateCorrispettivi',
        'Conto utilizzato per la differenza tra ricavi e incassi '
        + 'dovuta agli omaggi (NonRiscossoOmaggio),\n'
        + 'cioè la merce tassata ma non incassata.'
    );

    this.addParam(
        convertedParam, param,
        'codiceIvaVentilazione',
        'Codice IVA per ventilazione',
        'string',
        Settings.DEFAULT_VALUES.codiceIvaVentilazione,
        'avanzateCorrispettivi',
        'Codice IVA utilizzato per i corrispettivi '
        + 'soggetti a ventilazione IVA (importo al lordo).'
    );


    return convertedParam;

};

/* aaaammgg -> gg.mm.aaaa, per descrizioni e messaggi */
Settings.prototype.formatDate = function (date) {
    if (!date || date.length !== 8)
        return date;
    return date.substr(6, 2) + "." + date.substr(4, 2) + "." + date.substr(0, 4);
};

Settings.prototype.getErrorMessage = function (errorId) {
    //Document language
    var lang = 'en';
    if (this.banDocument)
        lang = this.banDocument.locale;
    if (lang.length > 2)
        lang = lang.substr(0, 2);
    var rtnMsg = '';
    if (errorId == this.ID_ERR_LICENSE_NOTVALID) {
        if (lang == 'it')
            rtnMsg = "Questa estensione richiede Banana Contabilità+ Advanced";
        else
            rtnMsg = "This extension requires Banana Accounting+ Advanced";
    }
    else if (errorId == this.ID_ERR_VERSION_NOTSUPPORTED) {
        if (lang == 'it')
            rtnMsg = "Lo script non funziona con la vostra attuale versione di Banana Contabilità.\nVersione minima richiesta: %1.\nPer aggiornare o per maggiori informazioni cliccare su Aiuto";
        else
            rtnMsg = "This script does not run with your current version of Banana Accounting.\nMinimum version required: %1.\nTo update or for more information click on Help";
    }
    return rtnMsg + " [" + errorId + "] ";
}


Settings.prototype.initParam = function () {
    var param = {};
    param.version = Settings.VERSION;

    /* codici IVA e contropartite per aliquota/natura */
    param.tabellaCodiciIvaFatture = '';
    param.tabellaCodiciIvaCorrispettivi = '';

    /* fatture elettroniche */
    param.contoContropartitaAcquisti = Settings.DEFAULT_VALUES.contoContropartitaAcquisti;
    param.contoContropartitaVendite = Settings.DEFAULT_VALUES.contoContropartitaVendite;
    param.creaContiMancanti = true;
    param.gruppoClienti = '';
    param.gruppoFornitori = '';
    param.numerazioneClienti = '10000';
    param.numerazioneFornitori = '20000';
    param.contoRitenuta = Settings.DEFAULT_VALUES.contoRitenuta;
    param.contoBollo = Settings.DEFAULT_VALUES.contoBollo;
    param.contoCassaPrevidenziale = Settings.DEFAULT_VALUES.contoCassaPrevidenziale;
    param.contoArrotondamento = Settings.DEFAULT_VALUES.contoArrotondamento;

    /* corrispettivi telematici */
    param.contoContanti = Settings.DEFAULT_VALUES.contoContanti;
    param.contoPagamentiElettronici = Settings.DEFAULT_VALUES.contoPagamentiElettronici;
    param.contoContropartita = Settings.DEFAULT_VALUES.contoContropartita;
    param.contoTicket = Settings.DEFAULT_VALUES.contoTicket;
    param.contoSconti = Settings.DEFAULT_VALUES.contoSconti;
    param.contoNonRiscosso = Settings.DEFAULT_VALUES.contoNonRiscosso;
    param.contoBeniInSospeso = Settings.DEFAULT_VALUES.contoBeniInSospeso;
    param.contoOmaggi = Settings.DEFAULT_VALUES.contoOmaggi;
    param.codiceIvaVentilazione = Settings.DEFAULT_VALUES.codiceIvaVentilazione;

    return param;
};

Settings.prototype.loadAccountingInfo = function () {
    var accountingInfo = {};
    accountingInfo.isDoubleEntry = false;
    accountingInfo.isIncomeExpenses = false;
    accountingInfo.isCashBook = false;
    accountingInfo.multiCurrency = false;
    accountingInfo.withVat = false;
    accountingInfo.vatAccount = "";
    accountingInfo.customersGroup = "";
    accountingInfo.suppliersGroup = "";
    accountingInfo.vatNumber = "";
    accountingInfo.fiscalNumber = "";
    accountingInfo.baseCurrency = "";

    if (this.banDocument) {
        var fileGroup = this.banDocument.info("Base", "FileTypeGroup");
        var fileNumber = this.banDocument.info("Base", "FileTypeNumber");
        var fileVersion = this.banDocument.info("Base", "FileTypeVersion");

        if (fileGroup == "100")
            accountingInfo.isDoubleEntry = true;
        else if (fileGroup == "110")
            accountingInfo.isIncomeExpenses = true;
        else if (fileGroup == "130")
            accountingInfo.isCashBook = true;

        if (fileNumber == "110") {
            accountingInfo.withVat = true;
        }
        if (fileNumber == "120") {
            accountingInfo.multiCurrency = true;
        }
        if (fileNumber == "130") {
            accountingInfo.multiCurrency = true;
            accountingInfo.withVat = true;
        }

        if (this.banDocument.info("AccountingDataBase", "VatAccount"))
            accountingInfo.vatAccount = this.banDocument.info("AccountingDataBase", "VatAccount");

        if (this.banDocument.info("AccountingDataBase", "CustomersGroup"))
            accountingInfo.customersGroup = this.banDocument.info("AccountingDataBase", "CustomersGroup");
        if (this.banDocument.info("AccountingDataBase", "SuppliersGroup"))
            accountingInfo.suppliersGroup = this.banDocument.info("AccountingDataBase", "SuppliersGroup");

        if (this.banDocument.info("AccountingDataBase", "VatNumber"))
            accountingInfo.vatNumber = this.banDocument.info("AccountingDataBase", "VatNumber");
        if (this.banDocument.info("AccountingDataBase", "FiscalNumber"))
            accountingInfo.fiscalNumber = this.banDocument.info("AccountingDataBase", "FiscalNumber");

        if (this.banDocument.info("AccountingDataBase", "BasicCurrency"))
            accountingInfo.baseCurrency = this.banDocument.info("AccountingDataBase", "BasicCurrency");
    }
    return accountingInfo;
}

/*
 * Converte il testo di tabellaCodiciIva in un oggetto.
 * Ogni riga ha la forma CHIAVE=codiceIva[,contropartita], dove CHIAVE è il
 * segnaposto generato dalle estensioni senza le parentesi quadre:
 * la lettera A per gli acquisti o V per le vendite, l'aliquota con due decimali
 * e, se presente, il codice natura separato da _ . Per esempio:
 *   A22.00=M22
 *   V22.00=V22,3000
 *   A0.00_N6.1=M22-RC,6000
 * Le righe vuote e quelle che iniziano con # o // vengono ignorate.
*/
Settings.prototype.parseVatTable = function (param, tipoImportazione) {
    var table = {};
    var nomeParametro = tipoImportazione === 'corrispettivi' ?
        'tabellaCodiciIvaCorrispettivi' :
        'tabellaCodiciIvaFatture';
    if (!param || !param[nomeParametro])
        return table;
    var lines = String(param[nomeParametro]).split(/[\r\n]+/);
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (line.length <= 0 || line.indexOf('#') === 0 || line.indexOf('//') === 0)
            continue;
        var pos = line.indexOf('=');
        if (pos <= 0)
            continue;
        var key = line.substring(0, pos).trim().toUpperCase();
        //la chiave può essere indicata anche tra parentesi quadre
        key = key.replace(/^\[/, '').replace(/\]$/, '');
        if (key.length <= 0)
            continue;
        var value = line.substring(pos + 1).trim();
        var parts = value.split(',');
        table[key] = {
            "vatCode": parts[0] ? parts[0].trim() : '',
            "account": parts.length > 1 && parts[1] ? parts[1].trim() : ''
        };
    }
    return table;
}

Settings.prototype.showDialog = function () {
    if (!this.verifyBananaVersion())
        return false;

    if (typeof (Banana.Ui.openPropertyEditor) === 'undefined')
        return false;

    var param = this.initParam();
    var savedParam = Banana.document.getScriptSettings("import_efattura");
    if (savedParam && savedParam.length > 0) {
        param = JSON.parse(savedParam);
        param = this.verifyParam(param);
    }

    var dialogTitle = 'Impostazioni';
    var convertedParam = this.convertParam(param);
    var pageAnchor = 'ch.banana.it.import.efattura';
    if (!Banana.Ui.openPropertyEditor(dialogTitle, convertedParam, pageAnchor))
        return false;
    for (var i = 0; i < convertedParam.data.length; i++) {
        // Read values to param (through the readValue function)
        convertedParam.data[i].readValue();
    }

    var paramToString = JSON.stringify(param);
    var value = Banana.document.setScriptSettings("import_efattura", paramToString);
    return true;
}

Settings.prototype.verifyParam = function (param) {
    if (!param || !param.version)
        return this.initParam();

    if (param.version !== Settings.VERSION)
        return this.initParam();

    //completa i parametri mancanti con i valori predefiniti
    var defaults = this.initParam();
    for (var name in defaults) {
        if (name === 'version')
            continue;
        if (param[name] === undefined || param[name] === null)
            param[name] = defaults[name];
    }

    param.creaContiMancanti = param.creaContiMancanti ? true : false;

    return param;
}

Settings.prototype.verifyBananaVersion = function () {
    if (!this.banDocument)
        return false;

    //Banana+ is required
    var requiredVersion = "10.2";
    if (Banana.compareVersion && Banana.compareVersion(Banana.application.version, requiredVersion) < 0) {
        var msg = this.getErrorMessage(this.ID_ERR_VERSION_NOTSUPPORTED);
        msg = msg.replace("%1", requiredVersion);
        this.banDocument.addMessage(msg, this.ID_ERR_VERSION_NOTSUPPORTED);
        return false;
    }

    if (!Banana.application.license || Banana.application.license.licenseType !== "advanced") {
        var msg = this.getErrorMessage(this.ID_ERR_LICENSE_NOTVALID);
        this.banDocument.addMessage(msg, this.ID_ERR_LICENSE_NOTVALID);
        return false;
    }

    return true;
}

/*
 * Determina se un importo XML è al netto o al lordo dell'IVA,
 * confrontando l'imposta dichiarata con quella calcolata
 * applicando l'aliquota o scorporandola dall'importo.
 *
 * Parametri:
 *   importo  - importo indicato nel file XML
 *   imposta  - importo IVA dichiarato nel file XML
 *   aliquota - aliquota IVA in percentuale
 *
 * Valori restituiti:
 *   "1"  - importo al netto dell'IVA (IVA esclusa)
 *   "0"  - importo al lordo dell'IVA (IVA inclusa)
 *   null - valori non validi, incoerenti o ambigui
 *
 * Il confronto ammette una tolleranza di un centesimo.
 * Con aliquota zero non è possibile distinguere netto e lordo.
 *
 */

Settings.prototype.getVatAmountType = function (
    importo, imposta, aliquota
) {
    var amount = Number(importo);
    var vat = Number(imposta);
    var rate = Number(String(aliquota).replace(",", "."));

    if (!isFinite(amount) || !isFinite(vat) ||
        !isFinite(rate) || rate <= 0) {
        return null;
    }

    // IVA calcolata sull'importo netto, arrotondata ai centesimi
    var ivaNetto = Banana.SDecimal.round(
        amount * rate / 100, { 'decimals': 2 }
    );

    // IVA scorporata dall'importo lordo, arrotondata ai centesimi
    var ivaLordo = Banana.SDecimal.round(
        amount * rate / (100 + rate), { 'decimals': 2 }
    );

    var differenzaNetto = Banana.SDecimal.abs(
        Banana.SDecimal.subtract(vat, ivaNetto)
    );
    var differenzaLordo = Banana.SDecimal.abs(
        Banana.SDecimal.subtract(vat, ivaLordo)
    );

    // Tolleranza di un centesimo
    var nettoValido = Banana.SDecimal.compare(differenzaNetto, "0.01") <= 0;
    var lordoValido = Banana.SDecimal.compare(differenzaLordo, "0.01") <= 0;

    if (nettoValido && !lordoValido)
        return "1";

    if (lordoValido && !nettoValido)
        return "0";

    return null;
};


/*
 * Riepilogo dell'importazione, mostrato prima del dialogo di conferma delle registrazioni.
 * I messaggi emessi durante l'elaborazione di un file vengono raccolti: se il file
 * produce registrazioni diventano avvisi nella finestra dei messaggi, altrimenti
 * sono il motivo per cui il file non è stato importato.
 */
function ImportSummary(documentLabel, feminine) {
    this.documentLabel = documentLabel;
    // plural adjective ending agreeing with the label (fatture -> e, corrispettivi -> i)
    this.ending = feminine ? "e" : "i";
    this.imported = [];
    this.duplicates = [];
    this.discarded = [];
    // messages not tied to a file (e.g. unsupported accounting type)
    this.generalMessages = [];
    // null outside a file: messages go straight to the message window
    this.fileMessages = null;
    this.fileDuplicates = 0;
}

ImportSummary.prototype.addImported = function (label) {
    this.imported.push(label);
};

ImportSummary.prototype.addDuplicate = function (label) {
    this.duplicates.push(label);
};

ImportSummary.prototype.beginFile = function () {
    this.fileMessages = [];
    this.fileDuplicates = this.duplicates.length;
};

/* Ritorna true se il messaggio è stato raccolto per il file in elaborazione */
ImportSummary.prototype.collect = function (msg) {
    if (!this.fileMessages) {
        // also shown in the message window
        this.generalMessages.push(msg);
        return false;
    }
    this.fileMessages.push(msg);
    return true;
};

ImportSummary.prototype.hasFileMessages = function () {
    return this.fileMessages !== null && this.fileMessages.length > 0;
};

ImportSummary.prototype.endFile = function (fileName, produced, banDocument) {
    var messages = this.fileMessages || [];
    this.fileMessages = null;

    if (produced) {
        for (var i = 0; i < messages.length; i++) {
            if (banDocument && banDocument.addMessage)
                banDocument.addMessage(messages[i]);
        }
        return;
    }

    // a file whose documents are all duplicates is already listed among the duplicates
    var onlyDuplicates = this.duplicates.length > this.fileDuplicates && messages.length === 0;
    if (onlyDuplicates)
        return;

    var reasons = [];
    for (var j = 0; j < messages.length; j++) {
        // the file name is already at the start of the line
        reasons.push(messages[j].split(": " + fileName).join("").split(" (" + fileName + ")").join(""));
    }
    if (reasons.length === 0)
        reasons.push("nessun dato da importare");
    this.discarded.push(this.shortenPath(fileName) + ": " + reasons.join("; "));
};

/*
 * Accorcia un percorso lungo mantenendo l'inizio e il nome del file:
 * C:/Users/nome/.../fattura.xml
 */
ImportSummary.prototype.shortenPath = function (path, maxLength) {
    path = String(path || "");
    maxLength = maxLength || 60;
    if (path.length <= maxLength)
        return path;
    var sepIndex = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
    var baseName = sepIndex >= 0 ? path.substr(sepIndex) : path;
    // the file name alone is already too long: keep its end
    if (baseName.length + 3 >= maxLength)
        return "..." + path.substr(path.length - maxLength + 3);
    return path.substr(0, maxLength - baseName.length - 3) + "..." + baseName;
};

ImportSummary.prototype.getText = function () {
    var text = this.documentLabel + " pront" + this.ending + " per l'importazione: " + this.imported.length;
    for (var g = 0; g < this.generalMessages.length; g++)
        text += "\n" + this.generalMessages[g];

    if (this.duplicates.length > 0) {
        text += "\n\n" + this.documentLabel + " non importat" + this.ending +
            " perché già presenti nella contabilità: " + this.duplicates.length;
        for (var i = 0; i < this.duplicates.length; i++)
            text += "\n- " + this.duplicates[i];
    }

    if (this.discarded.length > 0) {
        text += "\n\nFile non importati: " + this.discarded.length;
        for (var j = 0; j < this.discarded.length; j++)
            text += "\n- " + this.discarded[j];
    }

    return text;
};

ImportSummary.prototype.show = function () {
    Banana.Ui.showText("Riepilogo importazione", this.getText());
};
