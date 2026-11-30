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
// @id = ch.banana.it.import.efattura
// @api = 1.0
// @pubdate = 2026-11-30
// @publisher = Banana.ch SA
// @description = Importa fatture elettroniche
// @task = import.file
// @doctype = *
// @docproperties =
// @inputdatasource = opendirdialog
// @inputfilefilter = *.xml
// @timeout = -1
// @includejs = ch.banana.it.import.efattura.settings.js

//Main function
function exec(inData) {

    if (!Banana.document || !inData || inData.length <= 0)
        return "@Cancel";

    Banana.application.clearMessages();
    
    var eFatturaImport = new EFatturaImport(Banana.document);
    var settings = new Settings(Banana.document);

    if (!settings.verifyBananaVersion())
        return "@Cancel";

    //inData contiene i dati delle fatture in formato XML
    var xmlData = {};
    try {
        xmlData = JSON.parse(inData);
    }
    catch (e) {
        xmlData[0] = inData;
    }

    if (!xmlData)
        return "@Cancel";

    var savedParam = Banana.document.getScriptSettings("import_efattura");
    if (savedParam && savedParam.length > 0) {
        eFatturaImport.setParam(JSON.parse(savedParam));
    }

    var jsonData = eFatturaImport.createJsonDocument(xmlData);

    // single summary message at the end; nothing to confirm if no rows
    eFatturaImport.summary.show(eFatturaImport.banDocument, eFatturaImport.HELP_ID);
    if (!jsonData || jsonData.length <= 0)
        return "@Cancel";

    var documentChange = { "format": "documentChange", "error": "" };
    documentChange["data"] = jsonData;

    //TO DEBUG SHOW THE INTERMEDIARY TEXT
    //Banana.Ui.showText(JSON.stringify(documentChange, null, 3));

    //si può ritornare l'oggetto json oppure la stringa
    //return JSON.stringify(documentChange, null, 3);
    return documentChange;
}

function settingsDialog() {
    var settings = new Settings(Banana.document);
    return settings.showDialog();
}

/*Function called from converter*/
function setup() {
}

function EFatturaImport(banDocument) {
    this.banDocument = banDocument;
    if (this.banDocument === undefined)
        this.banDocument = Banana.document;

    //array dei documenti json che contengono i dati per modificare il file contabile
    this.jsonDocArray = [];
    //elenco dei clienti/fornitori presenti nella tabella Conti
    this.accounts = {};
    //numerazione iniziale conti clienti
    this.customerIdCounter = 10000;
    //numerazione iniziale conti fornitori
    this.supplierIdCounter = 20000;
    // ExternalReference of invoices already in the Transactions table (upper case)
    this.existingInvoices = {};
    // fatture aggiunte da questa importazione: chiave -> nome del file di origine
    this.newInvoices = {};
    //codici IVA e contropartite per aliquota, dalle impostazioni
    this.vatTable = {};
    //parametri che l'utente può modificare tramite dialogo
    this.initParam();
    this.settings = new Settings(this.banDocument);
    this.summary = new ImportSummary("Fatture elettroniche", true);
    // message id of the final summary, linked to the help page like ID_ERR_*
    this.HELP_ID = "ID_MSG_IMPORT_SUMMARY";
}

/*Il metodo createJsonDocument() riprende i dati dal file xml della fattura elettronica
  e li trasforma in formato json per essere importati nella tabella Registrazioni
*/
EFatturaImport.prototype.createJsonDocument = function (inData) {
    this.load();
    for (var srcFileName in inData) {
        this.summary.beginFile();
        var jsonDoc = this.createJsonDocument_File(inData[srcFileName], srcFileName);
        if (jsonDoc)
            this.jsonDocArray.push(jsonDoc);
        this.summary.endFile(srcFileName, jsonDoc !== null, this.banDocument);
    }
    return this.jsonDocArray;
}

/* Elabora un singolo file xml. Ritorna il documento json, oppure null se il file non produce registrazioni */
EFatturaImport.prototype.createJsonDocument_File = function (xmlText, srcFileName) {
    var xmlFile = null;
    try {
        xmlFile = Banana.Xml.parse(xmlText);
    }
    catch (e) {
        xmlFile = null;
    }
    var xmlRoot = xmlFile ? xmlFile.firstChildElement() : null;
    if (!xmlRoot) {
        this.message("XML non valido");
        return null;
    }

    var jsonDoc = this.createJsonDocument_Init();
    //aggiunge/aggiorna i clienti/fornitori nella tabella conti
    var accountId = this.createJsonDocument_AddAccount(jsonDoc, xmlRoot, srcFileName);
    if (accountId.length <= 0) {
        if (!this.summary.hasFileMessages())
            this.message("dati del cliente o fornitore mancanti, il file non sembra una fattura elettronica");
        return null;
    }

    //aggiunge le fatture nel documento json
    var totTransactions = this.createJsonDocument_AddTransactions(jsonDoc, xmlRoot, srcFileName, accountId);
    if (totTransactions <= 0)
        return null;

    return jsonDoc;
}


EFatturaImport.prototype.createJsonDocument_AddAccount = function (jsonDoc, xmlRoot, srcFileName) {

    var invoiceNode = xmlRoot.firstChildElement('FatturaElettronicaHeader');
    if (!invoiceNode)
        return "";
    let isCustomer = this.isCustomer(invoiceNode);

    var accountNode = null;
    if (isCustomer)
        accountNode = invoiceNode.firstChildElement('CessionarioCommittente');
    else
        accountNode = invoiceNode.firstChildElement('CedentePrestatore');

    if (!accountNode
        || !accountNode.firstChildElement('Sede')
        || !accountNode.firstChildElement('DatiAnagrafici')
        || !accountNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica'))
        return "";

    //cerca il cliente/fornitore in this.accounts
    //se non lo trova ne aggiunge uno nuovo
    let operationName = "";
    var accountId = this.getAccountId(accountNode, isCustomer);
    if (accountId.length <= 0) {
        if (!this.param.creaContiMancanti) {
            this.message("Il " + (isCustomer ? "cliente" : "fornitore") +
                " non è presente nella tabella Conti e " +
                "la creazione automatica dei conti è disattivata nelle impostazioni: " +
                "documento non importato.");
            return "";
        }
        accountId = this.getAccountIdNew(isCustomer);
        operationName = "add";
    }

    var nome = "", cognome = "", denominazione = "", indirizzo = "", numerocivico = "", cap = "", comune = "", provincia = "", nazione = "";
    var idPaese = "", partitaIva = "", codiceFiscale = "";
    if (accountNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Nome'))
        nome = accountNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Nome').text.trim();
    if (accountNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Cognome'))
        cognome = accountNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Cognome').text.trim();
    if (accountNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Denominazione'))
        denominazione = accountNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Denominazione').text.trim();
    if (accountNode.firstChildElement('Sede').firstChildElement('Indirizzo'))
        indirizzo = accountNode.firstChildElement('Sede').firstChildElement('Indirizzo').text.trim();
    if (accountNode.firstChildElement('Sede').firstChildElement('NumeroCivico'))
        numerocivico = accountNode.firstChildElement('Sede').firstChildElement('NumeroCivico').text.trim();
    if (accountNode.firstChildElement('Sede').firstChildElement('CAP'))
        cap = accountNode.firstChildElement('Sede').firstChildElement('CAP').text.trim();
    if (accountNode.firstChildElement('Sede').firstChildElement('Comune'))
        comune = accountNode.firstChildElement('Sede').firstChildElement('Comune').text.trim();
    if (accountNode.firstChildElement('Sede').firstChildElement('Provincia'))
        provincia = accountNode.firstChildElement('Sede').firstChildElement('Provincia').text.trim();
    if (accountNode.firstChildElement('Sede').firstChildElement('Nazione'))
        nazione = accountNode.firstChildElement('Sede').firstChildElement('Nazione').text.trim();
    if (accountNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA') &&
        accountNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdPaese'))
        idPaese = accountNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdPaese').text.trim();
    if (accountNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA') &&
        accountNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdCodice'))
        partitaIva = accountNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdCodice').text.trim();
    if (accountNode.firstChildElement('DatiAnagrafici').firstChildElement('CodiceFiscale'))
        codiceFiscale = accountNode.firstChildElement('DatiAnagrafici').firstChildElement('CodiceFiscale').text.trim();

    var divisa = "";
    if (xmlRoot.firstChildElement('FatturaElettronicaBody')
        && xmlRoot.firstChildElement('FatturaElettronicaBody').firstChildElement('DatiGenerali')
        && xmlRoot.firstChildElement('FatturaElettronicaBody').firstChildElement('DatiGenerali').firstChildElement('DatiGeneraliDocumento')) {
        var datiGeneraliDocNode = xmlRoot.firstChildElement('FatturaElettronicaBody').firstChildElement('DatiGenerali').firstChildElement('DatiGeneraliDocumento');
        divisa = datiGeneraliDocNode.firstChildElement('Divisa').text.trim();
    }

    var row = {};
    row.fields = {};
    if (nome.length > 0) {
        if (operationName == "add" || this.accounts[accountId].FirstName != nome) {
            row.fields["FirstName"] = nome;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (cognome.length > 0) {
        if (operationName == "add" || this.accounts[accountId].FamilyName != cognome) {
            row.fields["FamilyName"] = cognome;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (denominazione.length > 0) {
        if (operationName == "add" || this.accounts[accountId].OrganisationName != denominazione) {
            row.fields["OrganisationName"] = denominazione;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (indirizzo.length > 0 || numerocivico.length > 0) {
        if (indirizzo.length > 0 && numerocivico.length > 0)
            indirizzo = indirizzo + " " + numerocivico;
        else if (indirizzo.length <= 0 && numerocivico.length > 0)
            indirizzo = numerocivico;
        if (operationName == "add" || this.accounts[accountId].Street != indirizzo) {
            row.fields["Street"] = indirizzo;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (cap.length > 0) {
        if (operationName == "add" || this.accounts[accountId].PostalCode != cap) {
            row.fields["PostalCode"] = cap;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (comune.length > 0) {
        if (operationName == "add" || this.accounts[accountId].Locality != comune) {
            row.fields["Locality"] = comune;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (provincia.length > 0) {
        if (operationName == "add" || this.accounts[accountId].Region != provincia) {
            row.fields["Region"] = provincia;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (idPaese.length > 0) {
        if (operationName == "add" || this.accounts[accountId].CountryCode != idPaese) {
            row.fields["CountryCode"] = idPaese;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (partitaIva.length > 0) {
        if (operationName == "add" || this.accounts[accountId].VatNumber != partitaIva) {
            row.fields["VatNumber"] = partitaIva;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (codiceFiscale.length > 0) {
        if (operationName == "add" || this.accounts[accountId].FiscalNumber != codiceFiscale) {
            row.fields["FiscalNumber"] = codiceFiscale;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }
    if (divisa.length > 0 && this.accountingInfo.multiCurrency) {
        if (operationName == "add" || this.accounts[accountId].Currency != divisa) {
            row.fields["Currency"] = divisa;
            if (operationName.length <= 0)
                operationName = "modify";
        }
    }

    if (operationName.length <= 0)
        return accountId;

    if (operationName == "add") {
        var description = "";
        if (cognome.length > 0 || nome.length > 0)
            description = cognome + " " + nome;
        else if (denominazione.length > 0)
            description = denominazione;
        else if (codiceFiscale.length > 0)
            description = codiceFiscale;
        else if (partitaIva.length > 0)
            description = partitaIva;
        this.accounts[accountId].Description = description;
        row.fields["Description"] = description;
        if (isCustomer)
            row.fields["BClass"] = "1";
        else
            row.fields["BClass"] = "2";
        row.fields["Gr"] = this.accounts[accountId].Gr;
    }

    var sequence = this.accounts[accountId].sequence;
    if (sequence)
        sequence = sequence.toString();
    else
        sequence = "";

    row.fields["Account"] = accountId;
    row.operation = {};
    row.operation.name = operationName;
    row.operation.sequence = sequence;
    row.operation.srcFileName = srcFileName;

    var rowLists = jsonDoc.document.dataUnits["0"].data.rowLists[0];
    var index = parseInt(rowLists.rows.length);
    rowLists.rows[index.toString()] = row;

    this.accounts[accountId].FirstName = nome;
    this.accounts[accountId].FamilyName = cognome;
    this.accounts[accountId].OrganisationName = denominazione;
    this.accounts[accountId].Street = indirizzo;
    this.accounts[accountId].PostalCode = cap;
    this.accounts[accountId].Locality = comune;
    this.accounts[accountId].Region = provincia;
    this.accounts[accountId].CountryCode = idPaese;
    this.accounts[accountId].VatNumber = partitaIva;
    this.accounts[accountId].FiscalNumber = codiceFiscale;

    return accountId;
}

//Aggiunge le righe della fattura
EFatturaImport.prototype.createJsonDocument_AddTransactions = function (jsonDoc, xmlRoot, srcFileName, accountId) {

    if (!this.accounts[accountId])
        return 0;
    let isCustomer = this.accounts[accountId].isCustomer;
    //Conto contropartita definito nelle impostazioni.
    //Se non configurato, viene utilizzato il segnaposto predefinito.
    var contoContropartita = this.getContropartita(isCustomer);
    var invoiceNode = xmlRoot.firstChildElement('FatturaElettronicaBody');
    var totTransactions = 0;
    var issuerId = this.getIssuerId(xmlRoot);
    while (invoiceNode) {
        var datiGeneraliDocumento = invoiceNode.firstChildElement('DatiGenerali').firstChildElement('DatiGeneraliDocumento');
        if (!datiGeneraliDocumento) {
            break;
        }
        var dataFattura = datiGeneraliDocumento.firstChildElement('Data').text;
        dataFattura = dataFattura.replace(new RegExp('-', 'g'), '');
        //dataFattura = Banana.Converter.toInternalDateFormat(dataFattura, "yyyy-mm-dd");

        var description = '';
        var causaleNode = datiGeneraliDocumento.firstChildElement('Causale');
        while (causaleNode) {
            if (description.length > 0)
                description += ' ';
            description += causaleNode.text;
            causaleNode = causaleNode.nextSiblingElement('Causale');
        }
        if (description.length <= 0)
            description = "fatt. " + this.accounts[accountId].Description;

        var divisa = datiGeneraliDocumento.firstChildElement('Divisa').text;
        var noFattura = datiGeneraliDocumento.firstChildElement('Numero').text;

        // controlla se la fattura è già stata importata
        var key = this.getInvoiceReference(dataFattura, noFattura, issuerId);
        var duplicateMsg = "";
        if (this.existingInvoices[key.toUpperCase()])
            duplicateMsg = "è già registrata nella contabilità";
        else if (this.newInvoices[key.toUpperCase()])
            duplicateMsg = "è già presente nel file " + this.summary.shortenPath(this.newInvoices[key.toUpperCase()]);
        var invoiceLabel = "n. " + noFattura + " del " + this.settings.formatDate(dataFattura) +
            " – " + this.accounts[accountId].Description;
        if (duplicateMsg) {
            this.summary.addDuplicate(invoiceLabel + " (" + duplicateMsg + ")");
            // salta solo questa fattura: avanza prima del continue, altrimenti il ciclo non termina
            invoiceNode = invoiceNode.nextSiblingElement('FatturaElettronicaBody');
            continue;
        }
        var bodyRowsStart = totTransactions;

        // Date and DateDocument both use the invoice date
        var dataRegistrazione = dataFattura;
        //somma di imponibili e imposte dei riepiloghi, per il controllo di quadratura
        var totaleRiepiloghi = "0.00";

        var row = {};
        row.operation = {};
        row.operation.name = "add";
        row.operation.srcFileName = srcFileName;
        row.fields = {};
        row.fields["Date"] = dataRegistrazione;
        row.fields["DateDocument"] = dataFattura;
        row.fields["ExternalReference"] = key;
        row.fields["Doc"] = noFattura;
        row.fields["DocInvoice"] = noFattura;
        row.fields["Description"] = description;
        var totalAmount = '';
        if (datiGeneraliDocumento.firstChildElement('ImportoTotaleDocumento'))
            totalAmount = datiGeneraliDocumento.firstChildElement('ImportoTotaleDocumento').text.trim();
        if (totalAmount.length <= 0)
            this.message("Fattura " + noFattura + " del " + this.settings.formatDate(dataFattura) +
                " (" + srcFileName + "): manca ImportoTotaleDocumento, la riga del " +
                (isCustomer ? "cliente" : "fornitore") + " è senza importo. Completare la registrazione a mano.");
        var signTotalAmount = Banana.SDecimal.sign(totalAmount);
        if (this.accountingInfo.isDoubleEntry) {
            if (signTotalAmount >= 0) {
                if (isCustomer)
                    row.fields["AccountDebit"] = accountId;
                else
                    row.fields["AccountCredit"] = accountId;
            }
            else {
                totalAmount = Banana.SDecimal.invert(totalAmount);
                if (isCustomer)
                    row.fields["AccountCredit"] = accountId;
                else
                    row.fields["AccountDebit"] = accountId;
            }
            if (this.accountingInfo.multiCurrency) {
                row.fields["AmountCurrency"] = totalAmount;
                row.fields["ExchangeCurrency"] = divisa;
            }
            else {
                row.fields["Amount"] = totalAmount;
            }
        }
        else {
            if (signTotalAmount >= 0) {
                row.fields["Account"] = accountId;
                row.fields["Expenses"] = totalAmount;
            }
            else {
                row.fields["Account"] = accountId;
                row.fields["Income"] = Banana.SDecimal.invert(totalAmount);
            }
        }
        var rowLists = jsonDoc.document.dataUnits["1"].data.rowLists[0];
        var index = parseInt(rowLists.rows.length);
        rowLists.rows[index.toString()] = row;

        var datiRiepilogoNode = invoiceNode.firstChildElement('DatiBeniServizi').firstChildElement('DatiRiepilogo');
        while (datiRiepilogoNode) {
            var row = {};
            row.operation = {};
            row.operation.name = "add";
            row.operation.sequence = "";
            row.operation.srcFileName = srcFileName;
            row.fields = {};
            row.fields["Date"] = dataRegistrazione;
            row.fields["DateDocument"] = dataFattura;
            row.fields["ExternalReference"] = key;
            row.fields["Doc"] = noFattura;
            row.fields["DocInvoice"] = noFattura;
            row.fields["Description"] = description;
            /*
       <DatiRiepilogo>
            <AliquotaIVA>0.00</AliquotaIVA>
            <Natura>N2</Natura>
            <ImponibileImporto>3190.04</ImponibileImporto>
            <Imposta>0.00</Imposta>
            <EsigibilitaIVA>I</EsigibilitaIVA>
       </DatiRiepilogo>
           */
            var taxableAmount = datiRiepilogoNode.firstChildElement('ImponibileImporto').text.trim();
            var signTaxableAmount = Banana.SDecimal.sign(taxableAmount);

            var vatRate = "";
            var codiceNatura = "";
            if (datiRiepilogoNode.firstChildElement('AliquotaIVA'))
                vatRate = datiRiepilogoNode.firstChildElement('AliquotaIVA').text;
            if (datiRiepilogoNode.firstChildElement('Natura'))
                codiceNatura = datiRiepilogoNode.firstChildElement('Natura').text;
            //codice IVA e contropartita indicati nelle impostazioni per questa
            //aliquota/natura; in mancanza restano il segnaposto e il conto generale
            var vatInfo = this.getVatCodeInfo(accountId, vatRate, codiceNatura);
            var contoRiga = vatInfo.account ? vatInfo.account : contoContropartita;

            //somma dei riepiloghi (imponibile + imposta) prima di invertire gli importi
            var vatAmount = "0";
            if (datiRiepilogoNode.firstChildElement('Imposta'))
                vatAmount = datiRiepilogoNode.firstChildElement('Imposta').text.trim();

            var vatAmountType = "1";
            if (Number(vatRate) > 0) {
                var detectedType = this.settings.getVatAmountType(
                    taxableAmount, vatAmount, vatRate
                );

                // Nelle fatture FatturaPA, ImponibileImporto è al netto dell'IVA.
                // Il metodo condiviso viene utilizzato come controllo di coerenza.
                if (detectedType !== "1") {
                    this.message(
                        "Verificare gli importi IVA della fattura: " + srcFileName +
                        ", aliquota " + vatRate + "%" +
                        ", imponibile " + taxableAmount +
                        ", imposta " + vatAmount
                    );
                }
            }

            totaleRiepiloghi = Banana.SDecimal.add(totaleRiepiloghi,
                Banana.SDecimal.add(taxableAmount, vatAmount));

            if (this.accountingInfo.isDoubleEntry) {
                if (signTaxableAmount >= 0) {
                    if (isCustomer) {
                        row.fields["AccountCredit"] = contoRiga;
                    }
                    else {
                        row.fields["AccountDebit"] = contoRiga;
                    }
                }
                else {
                    if (isCustomer) {
                        row.fields["AccountDebit"] = contoRiga;
                    }
                    else {
                        row.fields["AccountCredit"] = contoRiga;
                    }
                    taxableAmount = Banana.SDecimal.invert(taxableAmount);
                }
                if (this.accountingInfo.multiCurrency) {
                    row.fields["ExchangeCurrency"] = divisa;
                    row.fields["AmountCurrency"] = taxableAmount;
                }
                else {
                    row.fields["Amount"] = taxableAmount;
                }
            }
            else {
                if (signTaxableAmount >= 0) {
                    row.fields["Account"] = contoRiga;
                    row.fields["Expenses"] = taxableAmount;
                }
                else {
                    row.fields["Account"] = contoRiga;
                    row.fields["Income"] = Banana.SDecimal.invert(taxableAmount);
                }
            }

            var vatCode = vatInfo.vatCode;
            if (signTaxableAmount < 0)
                vatCode = "-" + vatCode;
            row.fields["VatCode"] = vatCode;
            row.fields["VatAmountType"] = vatAmountType;

            var rowLists = jsonDoc.document.dataUnits["1"].data.rowLists[0];
            var index = parseInt(rowLists.rows.length);
            rowLists.rows[index.toString()] = row;

            datiRiepilogoNode = datiRiepilogoNode.nextSiblingElement('DatiRiepilogo');
            totTransactions++;
        }

        //Il totale del documento può non coincidere con la somma dei riepiloghi IVA:
        //ritenuta d'acconto, imposta di bollo, cassa previdenziale, sconti e
        //arrotondamenti non sono compresi nei dati di riepilogo. La differenza viene
        //registrata sul conto indicato nelle impostazioni, così la registrazione
        //quadra; se il conto non è indicato viene soltanto segnalata.
        //Il caso di totale negativo non viene trattato, per non alterare l'inversione
        //dei conti fatta sopra.
        if (totTransactions > 0 && signTotalAmount >= 0 && totalAmount.length > 0) {
            var differenza = Banana.SDecimal.subtract(totalAmount, totaleRiepiloghi);
            if (Banana.SDecimal.compare(differenza, "0") !== 0) {
                var caso = this.getContoDifferenza(datiGeneraliDocumento);
                if (caso.account) {
                    //se il totale supera i riepiloghi la differenza va sul lato
                    //della contropartita, altrimenti su quello del cliente/fornitore
                    var differenzaSulLatoContropartita = Banana.SDecimal.compare(differenza, "0") > 0;
                    var importoDifferenza = differenzaSulLatoContropartita ?
                        differenza : Banana.SDecimal.invert(differenza);
                    var isDebit = differenzaSulLatoContropartita ? !isCustomer : isCustomer;
                    this.addDifferenceRow(jsonDoc, {
                        "srcFileName": srcFileName,
                        "date": dataRegistrazione,
                        "dateDocument": dataFattura,
                        "externalReference": key,
                        "doc": noFattura,
                        "description": description + " - " + caso.label
                    }, caso.account, importoDifferenza, isDebit, divisa);
                }
                else {
                    this.message("Il totale del documento " + noFattura + " (" + srcFileName +
                        ") differisce di " + differenza + " dalla somma dei riepiloghi IVA (" +
                        caso.label + "): indicare il " + caso.parametro +
                        " nelle impostazioni, oppure completare la registrazione a mano.");
                }
            }
        }

        // registra solo le fatture che hanno prodotto righe, così una fattura scartata non risulta importata
        if (totTransactions > bodyRowsStart) {
            this.newInvoices[key.toUpperCase()] = srcFileName;
            this.summary.addImported(invoiceLabel);
        }

        invoiceNode = invoiceNode.nextSiblingElement('FatturaElettronicaBody');
    }
    return totTransactions;
}

EFatturaImport.prototype.createJsonDocument_Init = function () {
    var jsonDoc = {};
    jsonDoc.document = {};
    jsonDoc.fileVersion = "1.0.0";

    var dataUnitAccounts = {};
    jsonDoc.document.dataUnits = [];
    jsonDoc.document.dataUnits["0"] = dataUnitAccounts;
    dataUnitAccounts.data = {};
    dataUnitAccounts.data.rowLists = [];
    dataUnitAccounts.data.rowLists[0] = {};
    dataUnitAccounts.data.rowLists[0].rows = [];
    dataUnitAccounts.id = "Accounts";
    dataUnitAccounts.nameXml = "Accounts";
    dataUnitAccounts.nid = 100;

    var dataUnitTransactions = {};
    jsonDoc.document.dataUnits["1"] = dataUnitTransactions;
    dataUnitTransactions.data = {};
    dataUnitTransactions.data.rowLists = [];
    dataUnitTransactions.data.rowLists[0] = {};
    dataUnitTransactions.data.rowLists[0].rows = [];
    dataUnitTransactions.id = "Transactions";
    dataUnitTransactions.nameXml = "Transactions";
    dataUnitTransactions.nid = 103;

    /*var dataUnitVatCodes = {};
    jsonDoc.document.dataUnits["2"] = dataUnitVatCodes;
    dataUnitVatCodes.data = {};
    dataUnitVatCodes.data.rowLists = [];
    dataUnitVatCodes.data.rowLists[0] = {};
    dataUnitVatCodes.data.rowLists[0].rows = [];
    dataUnitVatCodes.id = "VatCodes";
    dataUnitVatCodes.nameXml = "VatCodes";
    dataUnitVatCodes.nid = 110;

    var dataUnitFileInfo = {};
    jsonDoc.document.dataUnits["3"] = dataUnitFileInfo;
    dataUnitFileInfo.data = {};
    dataUnitFileInfo.data.rowLists = [];
    dataUnitFileInfo.data.rowLists[0] = {};
    dataUnitFileInfo.data.rowLists[0].rows = [];
    dataUnitFileInfo.id = "FileInfo";
    dataUnitFileInfo.nameXml = "FileInfo";
    dataUnitFileInfo.nid = 1003;*/

    jsonDoc.creator = {};
    var d = new Date();
    var datestring = d.getFullYear() + ("0" + (d.getMonth() + 1)).slice(-2) + ("0" + d.getDate()).slice(-2);
    var timestring = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    jsonDoc.creator.executionDate = Banana.Converter.toInternalDateFormat(datestring, "yyyymmdd");
    jsonDoc.creator.executionTime = Banana.Converter.toInternalTimeFormat(timestring);
    jsonDoc.creator.name = Banana.script.getParamValue('id');
    jsonDoc.creator.version = "1.0";

    return jsonDoc;
}

/*cerca in this.accounts se esiste il cliente in base alla partita iva o codice fiscale)*/
EFatturaImport.prototype.getAccountId = function (xmlNode, isCustomer) {
    if (!xmlNode || !xmlNode.firstChildElement('DatiAnagrafici'))
        return "";

    var codiceFiscale = "", partitaIva = "", nazione = "";
    if (xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('CodiceFiscale'))
        codiceFiscale = xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('CodiceFiscale').text;
    if (xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA') &&
        xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdCodice'))
        partitaIva = xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdCodice').text;
    if (xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA') &&
        xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdPaese'))
        nazione = xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdPaese').text;

    for (var accountId in this.accounts) {
        //Se la fattura è emessa, cerca soltanto tra i clienti.
        //Rispettivamente se la fattura è ricevuta, cerca soltanto tra i fornitori.
        if (this.accounts[accountId].isCustomer !== isCustomer) {
            continue;
        }
        if (partitaIva.length > 0 && this.accounts[accountId].VatNumber === partitaIva) {
            return accountId;
        }
        if (codiceFiscale.length > 0 && this.accounts[accountId].FiscalNumber === codiceFiscale) {
            return accountId;
        }
    }

    //se non trova con partita iva e codice fiscale cerca con nome, cognome e paese
    /*var nome = "", cognome = "", denominazione = "", comune = "";
    if (xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Nome'))
        nome = xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Nome').text.trim().toLowerCase();
    if (xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Cognome'))
        cognome = xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Cognome').text.trim().toLowerCase();
    if (xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Denominazione'))
        denominazione = xmlNode.firstChildElement('DatiAnagrafici').firstChildElement('Anagrafica').firstChildElement('Denominazione').text.trim().toLowerCase();
    if (xmlNode.firstChildElement('Sede').firstChildElement('Comune'))
        comune = xmlNode.firstChildElement('Sede').firstChildElement('Comune').text.trim().toLowerCase();

    for (var accountId in this.accounts) {
        if (nome == this.accounts[accountId].FirstName.trim().toLowerCase() && cognome == this.accounts[accountId].FamilyName.trim().toLowerCase() &&
            denominazione == this.accounts[accountId].OrganisationName.trim().toLowerCase() && comune == this.accounts[accountId].Locality.trim().toLowerCase())
            return accountId;
    }*/

    return "";
}

EFatturaImport.prototype.getAccountIdNew = function (isCustomer) {

    var accountIdNew = "";
    var gr = "";
    var sequence = "";
    for (var accountId in this.accounts) {
        //se parametro isCustomer=true bisogna cercare solo nei conti clienti this.accounts[accountId].isCustomer
        if (parseInt(accountId) > accountIdNew && isCustomer && this.accounts[accountId].isCustomer) {
            accountIdNew = parseInt(accountId);
            gr = this.accounts[accountId].Gr;
            sequence = this.accounts[accountId].sequence;
        }
        else if (parseInt(accountId) > accountIdNew && !isCustomer && !this.accounts[accountId].isCustomer) {
            accountIdNew = parseInt(accountId);
            gr = this.accounts[accountId].Gr;
            sequence = this.accounts[accountId].sequence;
        }
    }

    if (parseInt(accountIdNew) > 0) {
        accountIdNew = parseInt(accountIdNew) + 1;

    }
    if (accountIdNew === "" && isCustomer) {
        accountIdNew = this.customerIdCounter;
        this.customerIdCounter = parseInt(this.customerIdCounter) + 1;
    }
    else if (accountIdNew === "" && !isCustomer) {
        accountIdNew = this.supplierIdCounter;
        this.supplierIdCounter = parseInt(this.supplierIdCounter + 1);
    }

    //segnale se il conto cliente/fornitore appartiene ad un gruppo diverso dal gruppo indicato nei parametri
    var gruppoImpostato = isCustomer ?
        this.param.gruppoClienti :
        this.param.gruppoFornitori;

    if (gr && gruppoImpostato && gr !== gruppoImpostato) {
        this.message(
            "Il gruppo " + (isCustomer ? "clienti" : "fornitori") +
            " indicato nelle impostazioni (" + gruppoImpostato +
            ") è diverso da quello dei conti esistenti (" + gr +
            "). Verrà utilizzato il gruppo " + gr + "."
        );
    }

    if (gr.length <= 0) {
       if (isCustomer && this.param.gruppoClienti) {
            //gruppo indicato nelle impostazioni
            gr = this.param.gruppoClienti;
        }
        else if (!isCustomer && this.param.gruppoFornitori) {
            gr = this.param.gruppoFornitori;
        }
        else if (isCustomer && this.accountingInfo.customersGroup) {
            gr = this.accountingInfo.customersGroup;
        }
        else if (!isCustomer && this.accountingInfo.suppliersGroup) {
            gr = this.accountingInfo.suppliersGroup;
        }
        else {
            //crea il gruppo clienti/fornitori se non esiste
            /*var tableAccounts = this.banDocument.table('Accounts');
            if (tableAccounts)
                sequence = tableAccounts.rowCount;
            gr = "FOR";
            let description = "Totale fornitori";
            if (isCustomer) {
                description = "Totale clienti";
                gr = "CLI";
            }
            var jsonDoc = this.createJsonDocument_Init();
            var row = {};
            row.fields = {};
            row.fields["Group"] = gr;
            row.fields["Description"] = description;
            row.operation = {};
            row.operation.name = "add";
            row.operation.sequence = sequence;
            var rowLists = jsonDoc.document.dataUnits["0"].data.rowLists[0];
            var index = parseInt(rowLists.rows.length);
            rowLists.rows[index.toString()] = row;
            this.jsonDocArray.unshift(jsonDoc);

            //imposta i gruppi nei dati base della contabilita
            var jsonDoc = this.createJsonDocument_Init();
            row = {};
            row.fields = {};
            row.fields["SectionXml"] = "AccountingDataBase";
            row.fields["IdXml"] = "SuppliersGroup";
            if (isCustomer)
                row.fields["IdXml"] = "CustomersGroup";
            row.fields["ValueXml"] = gr;
            row.operation = {};
            row.operation.name = "modify";
            var rowLists = jsonDoc.document.dataUnits["3"].data.rowLists[0];
            var index = parseInt(rowLists.rows.length);
            rowLists.rows[index.toString()] = row;
            this.jsonDocArray.unshift(jsonDoc);*/
        }
    }

    accountIdNew = accountIdNew.toString();
    this.accounts[accountIdNew] = {};
    this.accounts[accountIdNew].Gr = gr;
    this.accounts[accountIdNew].sequence = sequence + ".1";
    this.accounts[accountIdNew].isCustomer = isCustomer;
    this.accounts[accountIdNew].isSupplier = !isCustomer;
    return accountIdNew;
}

EFatturaImport.prototype.getVatCode = function (accountId, vatRate, codiceNatura) {
    return this.getVatCodeInfo(accountId, vatRate, codiceNatura).vatCode;
}

/*
 * Ritorna il codice IVA e l'eventuale contropartita da usare per un riepilogo.
 * Se nelle impostazioni è presente una riga per questa aliquota/natura si usano
 * i valori indicati, altrimenti si crea un codice IVA fittizio che può essere
 * associato a un codice IVA reale tramite le impostazioni dell'estensione
 * il codice è composto dall'aliquota e dal codice
 * natura, ad esempio [A0.00_N2] per acquisti 0% codice natura N2, ed è incluso
 * tra parentesi quadre in modo che non dia errore nel caso non venga sostituito.
*/
EFatturaImport.prototype.getVatCodeInfo = function (accountId, vatRate, codiceNatura) {
    let isCustomer = this.accounts[accountId].isCustomer;
    let vatCode = Banana.SDecimal.round(vatRate, { 'decimals': 2 });
    if (codiceNatura.length > 0) {
        vatCode += "_" + codiceNatura;
    }
    //V=IVA sulle vendite, A=IVA sugli acquisti
    if (isCustomer)
        vatCode = "V" + vatCode;
    else
        vatCode = "A" + vatCode;

    var entry = this.vatTable[vatCode.toUpperCase()];
    if (entry && entry.vatCode)
        return { "vatCode": entry.vatCode, "account": entry.account };

    return { "vatCode": "[" + vatCode + "]", "account": entry ? entry.account : "" };
}

/*
 * Conto contropartita per i ricavi (fatture emesse) o per i costi (fatture
 * ricevute). In mancanza si usa il conto contropartita generale e, se anche
 * quello non è indicato, il segnaposto [CA].
*/
EFatturaImport.prototype.getContropartita = function (isCustomer) {
    var conto = isCustomer ? this.param.contoContropartitaVendite : this.param.contoContropartitaAcquisti;
    if (!conto)
        conto = this.param.contoContropartita;
    if (!conto)
        conto = "[CA]";
    return conto;
}

/*
 * Stabilisce su quale conto registrare la differenza tra il totale del documento
 * e la somma dei riepiloghi IVA, in base ai blocchi dichiarati nella fattura.
*/
EFatturaImport.prototype.getContoDifferenza = function (datiGeneraliDocumento) {
    var casi = [
        {
            "node": 'DatiRitenuta', "account": this.param.contoRitenuta,
            "label": "ritenuta d'acconto", "parametro": "conto ritenuta d'acconto"
        },
        {
            "node": 'DatiBollo', "account": this.param.contoBollo,
            "label": "imposta di bollo", "parametro": "conto imposta di bollo"
        },
        {
            "node": 'DatiCassaPrevidenziale', "account": this.param.contoCassaPrevidenziale,
            "label": "cassa previdenziale", "parametro": "conto cassa previdenziale"
        },
        {
            "node": 'Arrotondamento', "account": this.param.contoArrotondamento,
            "label": "arrotondamento", "parametro": "conto arrotondamenti e differenze"
        }
    ];
    var presenti = [];
    for (var i = 0; i < casi.length; i++) {
        if (datiGeneraliDocumento.firstChildElement(casi[i].node))
            presenti.push(casi[i]);
    }
    if (presenti.length === 1)
        return presenti[0];
    //più casistiche insieme, oppure nessuna dichiarata: si usa il conto differenze
    return {
        "account": this.param.contoArrotondamento,
        "label": presenti.length > 1 ? "ritenute, bolli e altre somme" : "differenza",
        "parametro": "conto arrotondamenti e differenze"
    };
}

/*
 * Aggiunge la riga che porta a quadratura la registrazione
*/
EFatturaImport.prototype.addDifferenceRow = function (jsonDoc, rowData, conto, amount, isDebit, divisa) {
    var row = {};
    row.operation = {};
    row.operation.name = "add";
    row.operation.sequence = "";
    row.operation.srcFileName = rowData.srcFileName;
    row.fields = {};
    row.fields["Date"] = rowData.date;
    row.fields["DateDocument"] = rowData.dateDocument;
    row.fields["ExternalReference"] = rowData.externalReference;
    row.fields["Doc"] = rowData.doc;
    row.fields["DocInvoice"] = rowData.doc;
    row.fields["Description"] = rowData.description;
    if (this.accountingInfo.isDoubleEntry) {
        if (isDebit)
            row.fields["AccountDebit"] = conto;
        else
            row.fields["AccountCredit"] = conto;
        if (this.accountingInfo.multiCurrency) {
            row.fields["AmountCurrency"] = amount;
            row.fields["ExchangeCurrency"] = divisa;
        }
        else {
            row.fields["Amount"] = amount;
        }
    }
    else {
        row.fields["Account"] = conto;
        if (isDebit)
            row.fields["Expenses"] = amount;
        else
            row.fields["Income"] = amount;
    }
    var rowLists = jsonDoc.document.dataUnits["1"].data.rowLists[0];
    var index = parseInt(rowLists.rows.length);
    rowLists.rows[index.toString()] = row;
}

EFatturaImport.prototype.message = function (msg) {
    if (this.summary && this.summary.collect(msg))
        return;
    if (this.banDocument && this.banDocument.addMessage)
        this.banDocument.addMessage(msg);
}

EFatturaImport.prototype.initParam = function (param) {
    var settings = new Settings(Banana.document);
    this.param = settings.initParam();
}

/*
 * Ritorna true se si tratta di una fattura emessa (cliente)
 * (cod.fiscale del cedente/prestatore corrisponde al cod.fiscale dei dati base della contabilità)
 * Ritorna false se si tratta di una fattura ricevuta (fornitore)
 * (cod.fiscale del cessionario/committente corrisponde al cod.fiscale dei dati base della contabilità)
*/
EFatturaImport.prototype.isCustomer = function (invoiceNode) {
    if (!this.accountingInfo)
        return false;

    let vatNumberAccounting = this.accountingInfo.vatNumber;
    if (!vatNumberAccounting)
        return false;

    var accountNode = invoiceNode.firstChildElement('CedentePrestatore');
    if (!accountNode || !accountNode.firstChildElement('DatiAnagrafici'))
        return false;

    if (accountNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdCodice')) {
        let vatNumber = accountNode.firstChildElement('DatiAnagrafici').firstChildElement('IdFiscaleIVA').firstChildElement('IdCodice').text;
    if (vatNumberAccounting === vatNumber) {
            return true;
        }
    }
    return false;
}

EFatturaImport.prototype.load = function () {
    var settings = new Settings(this.banDocument);
    this.accountingInfo = settings.loadAccountingInfo();
    //codici IVA e contropartite per aliquota, dalle impostazioni
    this.vatTable = settings.parseVatTable(this.param, 'fatture');
    //numerazione iniziale dei conti, se indicata nelle impostazioni
    if (parseInt(this.param.numerazioneClienti) > 0)
        this.customerIdCounter = parseInt(this.param.numerazioneClienti);
    if (parseInt(this.param.numerazioneFornitori) > 0)
        this.supplierIdCounter = parseInt(this.param.numerazioneFornitori);
    this.loadAccounts();
    this.loadExistingInvoices();
}

/*
 * Ritorna i conti clienti/fornitori con gli indirizzi
*/
EFatturaImport.prototype.loadAccounts = function () {
    if (!this.banDocument)
        return;

    var tableAccounts = this.banDocument.table('Accounts');
    if (!tableAccounts)
        return;

    this.accounts = {};
    for (i = 0; i < tableAccounts.rowCount; i++) {
        var tRow = tableAccounts.row(i);
        var accountId = tRow.value('Account');
        if (!accountId)
            continue;
        // var groupId = tRow.value('Group');
        var grId = tRow.value('Gr');
        var vatNumber = tRow.value('VatNumber');
        var fiscalNumber = tRow.value('FiscalNumber');
        //commentato perché il metodo accountIsSupplier() rallenta troppo lo script
        //inoltre l'elenco dei fornitori non è aggiornato perché il giornale non viene ricalcolato tra l'esecuzione di più scripts
        /*var grSupplier = this.banDocument.accountIsSupplier(accountId);
        if (grSupplier.length <= 0)
            continue;*/

        var addAsSupplier = false;
        var addAsCustomer = false;
        if (this.accountingInfo.suppliersGroup.length > 0 && grId == this.accountingInfo.suppliersGroup)
            addAsSupplier = true;
        if (this.accountingInfo.customersGroup.length > 0 && grId == this.accountingInfo.customersGroup)
            addAsCustomer = true;
        if (!addAsSupplier && !addAsCustomer)
            continue;

        var jsonString = tRow.toJSON();
        var jsonObj = JSON.parse(jsonString);
        jsonObj.sequence = i;
        jsonObj.isCustomer = addAsCustomer;
        jsonObj.isSupplier = addAsSupplier;
        this.accounts[accountId] = jsonObj;
    }
}

/*
 * Riferimento della fattura per il controllo dei duplicati, salvato nella colonna ExternalReference:
 * FATXML:anno:numero:identificativo del cedente/prestatore
*/
EFatturaImport.prototype.getInvoiceReference = function (dataFattura, noFattura, issuerId) {
    return "FATXML:" + String(dataFattura).substr(0, 4) + ":" + noFattura + ":" + issuerId;
}

/*
 * Identificativo del cedente/prestatore: IdFiscaleIVA (obbligatorio nel tracciato),
 * in mancanza il codice fiscale
*/
EFatturaImport.prototype.getIssuerId = function (xmlRoot) {
    var header = xmlRoot.firstChildElement('FatturaElettronicaHeader');
    var cedente = header ? header.firstChildElement('CedentePrestatore') : null;
    var anagrafici = cedente ? cedente.firstChildElement('DatiAnagrafici') : null;
    if (!anagrafici)
        return "";
    var idFiscale = anagrafici.firstChildElement('IdFiscaleIVA');
    if (idFiscale) {
        var idPaese = idFiscale.firstChildElement('IdPaese');
        var idCodice = idFiscale.firstChildElement('IdCodice');
        if (idCodice && idCodice.text.trim())
            return ((idPaese ? idPaese.text.trim() : "") + idCodice.text.trim()).toUpperCase();
    }
    var codiceFiscale = anagrafici.firstChildElement('CodiceFiscale');
    if (codiceFiscale && codiceFiscale.text.trim())
        return codiceFiscale.text.trim().toUpperCase();
    return "";
}

/*
 * Carica i riferimenti delle fatture già importate (colonna ExternalReference),
 * per evitare di importare in doppio le fatture
*/
EFatturaImport.prototype.loadExistingInvoices = function () {
    this.existingInvoices = {};
    if (!this.banDocument)
        return;

    var tableTransactions = this.banDocument.table('Transactions');
    if (!tableTransactions)
        return;

    for (var i = 0; i < tableTransactions.rowCount; i++) {
        var reference = String(tableTransactions.row(i).value('ExternalReference') || "");
        if (reference.indexOf("FATXML:") === 0)
            this.existingInvoices[reference.toUpperCase()] = true;
    }
}

EFatturaImport.prototype.setParam = function (param) {
    var settings = new Settings(Banana.document);

    this.param = settings.initParam();
    if (param && typeof (param) === 'object') {
        this.param = param;
    } else if (param && typeof (param) === 'string') {
        this.param = JSON.parse(param);
    }
    this.param = settings.verifyParam(this.param);
}