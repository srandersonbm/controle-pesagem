// Lógica da aba "Dashboard": importa as planilhas .xlsx exportadas na aba Pesagem,
// agrupa por cliente/data, calcula GMD entre pesagens, @ produzida e custo por @,
// e desenha os gráficos comparativos. Tudo roda no navegador (sem servidor).

(function () {
  let pesagens = []; // { arquivo, cliente, produto, lote, data(ISO), custoDiario, quantidade, pesoTotal, pesoMedio, doentes, animais[] }
  let charts = {};

  const els = {
    fileInput: document.getElementById('fileInput'),
    listaArquivos: document.getElementById('listaArquivos'),
    dashboardActions: document.getElementById('dashboardActions'),
    btnLimpar: document.getElementById('btnLimparArquivos'),
    dashboardVazio: document.getElementById('dashboardVazio'),
    dashboardContent: document.getElementById('dashboardContent'),
    filtroCliente: document.getElementById('filtroCliente'),
    clienteLabel: document.getElementById('clienteSelecionadoLabel'),
    tabelaResumoBody: document.querySelector('#tabelaResumo tbody'),
    comparacaoCard: document.getElementById('comparacaoClientes'),
  };

  els.fileInput.addEventListener('change', handleFiles);
  els.filtroCliente.addEventListener('change', renderDashboard);
  els.btnLimpar.addEventListener('click', () => {
    if (!confirm('Remover todas as planilhas carregadas do dashboard?')) return;
    pesagens = [];
    atualizarListaArquivos();
    atualizarFiltroClientes();
    renderDashboard();
  });

  // ---------- leitura dos arquivos ----------
  function handleFiles(e) {
    const arquivos = Array.from(e.target.files);
    arquivos.forEach(file => {
      const reader = new FileReader();
      reader.onload = evt => {
        try {
          const data = new Uint8Array(evt.target.result);
          const wb = XLSX.read(data, { type: 'array' });
          const pesagem = parseWorkbook(wb, file.name);
          if (pesagem) {
            pesagens.push(pesagem);
            atualizarListaArquivos();
            atualizarFiltroClientes();
            renderDashboard();
          }
        } catch (err) {
          alert(`Não foi possível ler o arquivo "${file.name}". Verifique se é um Excel exportado pela aba Pesagem deste sistema.`);
        }
      };
      reader.readAsArrayBuffer(file);
    });
    e.target.value = ''; // permite selecionar o mesmo arquivo novamente depois
  }

  function parseWorkbook(wb, filename) {
    if (!wb.SheetNames.includes('Resumo') || !wb.SheetNames.includes('Animais')) {
      alert(`O arquivo "${filename}" não parece ser uma planilha exportada pelo sistema (faltam as abas "Resumo" e "Animais").`);
      return null;
    }

    const linhasResumo = XLSX.utils.sheet_to_json(wb.Sheets['Resumo'], { header: 1 });
    const resumo = {};
    linhasResumo.forEach(linha => {
      if (linha && linha[0] !== undefined && linha[0] !== '') resumo[linha[0]] = linha[1];
    });

    const linhasAnimais = XLSX.utils.sheet_to_json(wb.Sheets['Animais']);
    const animais = linhasAnimais.map(r => ({
      numero: r['Número'],
      peso: Number(r['Peso (Kg)']),
      doente: String(r['Doente'] || '').toLowerCase().startsWith('s')
    })).filter(a => !isNaN(a.peso));

    let dataISO = resumo['Data'];
    if (typeof dataISO === 'number') {
      // caso o Excel tenha convertido a data para número de série
      const d = XLSX.SSF.parse_date_code(dataISO);
      dataISO = `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
    }
    dataISO = dataISO ? String(dataISO).trim() : '';

    const quantidade = Number(resumo['Quantidade de animais']) || animais.length;
    const pesoTotal = Number(resumo['Peso total (Kg)']) || animais.reduce((s, a) => s + a.peso, 0);
    const pesoMedio = Number(resumo['Peso médio (Kg)']) || (quantidade ? pesoTotal / quantidade : 0);
    const custoDiario = parseFloat(resumo['Custo diário por animal (R$)']);

    return {
      arquivo: filename,
      cliente: String(resumo['Cliente'] || 'Cliente').trim() || 'Cliente',
      produto: String(resumo['Produto'] || '').trim(),
      lote: String(resumo['Lote'] || '').trim(),
      data: dataISO,
      custoDiario: isNaN(custoDiario) ? null : custoDiario,
      quantidade,
      pesoTotal,
      pesoMedio,
      doentes: Number(resumo['Animais doentes']) || animais.filter(a => a.doente).length,
      animais
    };
  }

  // ---------- lista de arquivos carregados ----------
  function atualizarListaArquivos() {
    els.listaArquivos.innerHTML = '';
    els.dashboardActions.style.display = pesagens.length ? '' : 'none';
    pesagens.forEach((p, i) => {
      const div = document.createElement('div');
      div.className = 'file-item';
      const aviso = p.data ? '' : ' ⚠️ sem data — não entrará nos cálculos de GMD';
      div.innerHTML = `
        <span>📄 <strong>${escapeHtml(p.cliente)}</strong>
          ${p.lote ? '— ' + escapeHtml(p.lote) : ''}
          — ${fmtDateBR(p.data)} — ${fmtInt(p.quantidade)} animais (peso médio ${fmtNum(p.pesoMedio)} Kg)${aviso}
        </span>
        <button class="btn-remover" data-idx="${i}">✕ remover</button>
      `;
      els.listaArquivos.appendChild(div);
    });
    els.listaArquivos.querySelectorAll('.btn-remover').forEach(btn => {
      btn.addEventListener('click', e => {
        pesagens.splice(+e.currentTarget.dataset.idx, 1);
        atualizarListaArquivos();
        atualizarFiltroClientes();
        renderDashboard();
      });
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function atualizarFiltroClientes() {
    const clientes = [...new Set(pesagens.map(p => p.cliente))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const atual = els.filtroCliente.value;
    els.filtroCliente.innerHTML = clientes.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (clientes.includes(atual)) els.filtroCliente.value = atual;
  }

  // ---------- agrupamento e cálculos ----------

  // Agrupa pesagens do MESMO cliente que ocorreram na MESMA data (ex: vários
  // lotes de peso pesados no mesmo dia) em um único "evento de pesagem",
  // somando os totais e recalculando o peso médio geral do rebanho naquele dia.
  function agruparPorData(lista) {
    const porData = {};
    lista.forEach(p => {
      if (!p.data) return;
      if (!porData[p.data]) porData[p.data] = { data: p.data, quantidade: 0, pesoTotal: 0, doentes: 0, custos: [], lotes: [] };
      const g = porData[p.data];
      g.quantidade += p.quantidade;
      g.pesoTotal += p.pesoTotal;
      g.doentes += p.doentes;
      if (p.custoDiario != null) g.custos.push(p.custoDiario);
      g.lotes.push(p.lote || p.arquivo);
    });
    return Object.values(porData)
      .map(g => ({
        ...g,
        pesoMedio: g.quantidade ? g.pesoTotal / g.quantidade : 0,
        custoDiarioMedio: g.custos.length ? g.custos.reduce((a, b) => a + b, 0) / g.custos.length : null,
        pctDoentes: g.quantidade ? (g.doentes / g.quantidade) * 100 : 0
      }))
      .sort((a, b) => a.data.localeCompare(b.data));
  }

  // Calcula o GMD, @ produzida e custo por @ entre cada par de pesagens consecutivas
  function calcularPeriodos(eventos) {
    const periodos = [];
    for (let i = 1; i < eventos.length; i++) {
      const a = eventos[i - 1];
      const b = eventos[i];
      const dias = daysBetween(a.data, b.data);
      if (dias <= 0) continue;
      const gmd = (b.pesoMedio - a.pesoMedio) / dias;
      const arrobaProduzida = (gmd * dias) / ARROBA_KG;
      const custoDiario = b.custoDiarioMedio != null ? b.custoDiarioMedio : a.custoDiarioMedio;
      const custoPorArroba = (custoDiario != null && gmd > 0) ? (custoDiario * ARROBA_KG) / gmd : null;
      periodos.push({
        label: `${fmtDateBR(a.data)} → ${fmtDateBR(b.data)}`,
        dias,
        pesoInicial: a.pesoMedio,
        pesoFinal: b.pesoMedio,
        gmd,
        arrobaProduzida,
        custoPorArroba
      });
    }
    return periodos;
  }

  // ---------- renderização ----------
  function renderDashboard() {
    const temDados = pesagens.length > 0;
    els.dashboardVazio.style.display = temDados ? 'none' : '';
    els.dashboardContent.style.display = temDados ? '' : 'none';
    if (!temDados) {
      destroyAllCharts();
      return;
    }

    const clientes = [...new Set(pesagens.map(p => p.cliente))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const clienteAtual = clientes.includes(els.filtroCliente.value) ? els.filtroCliente.value : clientes[0];
    els.filtroCliente.value = clienteAtual;
    els.clienteLabel.textContent = clienteAtual;

    const lista = pesagens.filter(p => p.cliente === clienteAtual);
    const eventos = agruparPorData(lista);
    const periodos = calcularPeriodos(eventos);

    renderChartsCliente(eventos, periodos);
    renderTabelaResumo(periodos);

    if (clientes.length > 1) {
      els.comparacaoCard.style.display = '';
      const comparacao = clientes.map(c => {
        const evs = agruparPorData(pesagens.filter(p => p.cliente === c));
        const pers = calcularPeriodos(evs);
        const gmdMedio = pers.length ? pers.reduce((s, p) => s + p.gmd, 0) / pers.length : 0;
        const arrobaMedia = pers.length ? pers.reduce((s, p) => s + p.arrobaProduzida, 0) / pers.length : 0;
        return { cliente: c, gmdMedio, arrobaMedia };
      });
      renderChartsComparacao(comparacao);
    } else {
      els.comparacaoCard.style.display = 'none';
      destroyChart('compGmd');
      destroyChart('compArroba');
    }
  }

  function chartOpts(extra) {
    return Object.assign({
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: false } }
    }, extra || {});
  }

  function destroyChart(key) {
    if (charts[key]) { charts[key].destroy(); delete charts[key]; }
  }
  function destroyAllCharts() {
    Object.keys(charts).forEach(destroyChart);
  }

  function renderChartsCliente(eventos, periodos) {
    ['peso', 'gmd', 'arroba', 'doentes'].forEach(destroyChart);

    charts.peso = new Chart(document.getElementById('chartPeso'), {
      type: 'line',
      data: {
        labels: eventos.map(e => fmtDateBR(e.data)),
        datasets: [{
          label: 'Peso médio (Kg)',
          data: eventos.map(e => Number(e.pesoMedio.toFixed(2))),
          borderColor: '#2d6a4f',
          backgroundColor: 'rgba(45,106,79,0.15)',
          fill: true,
          tension: 0.3
        }]
      },
      options: chartOpts()
    });

    charts.gmd = new Chart(document.getElementById('chartGMD'), {
      type: 'bar',
      data: {
        labels: periodos.map(p => p.label),
        datasets: [{
          label: 'GMD (kg/dia)',
          data: periodos.map(p => Number(p.gmd.toFixed(3))),
          backgroundColor: '#40916c'
        }]
      },
      options: chartOpts({ scales: { y: { beginAtZero: true } } })
    });

    charts.arroba = new Chart(document.getElementById('chartArroba'), {
      type: 'bar',
      data: {
        labels: periodos.map(p => p.label),
        datasets: [{
          label: '@ produzida',
          data: periodos.map(p => Number(p.arrobaProduzida.toFixed(2))),
          backgroundColor: '#74c69d'
        }]
      },
      options: chartOpts({ scales: { y: { beginAtZero: true } } })
    });

    charts.doentes = new Chart(document.getElementById('chartDoentes'), {
      type: 'line',
      data: {
        labels: eventos.map(e => fmtDateBR(e.data)),
        datasets: [{
          label: '% doentes',
          data: eventos.map(e => Number(e.pctDoentes.toFixed(1))),
          borderColor: '#d62828',
          backgroundColor: 'rgba(214,40,40,0.15)',
          fill: true,
          tension: 0.3
        }]
      },
      options: chartOpts({ scales: { y: { beginAtZero: true } } })
    });
  }

  function renderChartsComparacao(comparacao) {
    ['compGmd', 'compArroba'].forEach(destroyChart);

    charts.compGmd = new Chart(document.getElementById('chartCompGMD'), {
      type: 'bar',
      data: {
        labels: comparacao.map(c => c.cliente),
        datasets: [{
          label: 'GMD médio (kg/dia)',
          data: comparacao.map(c => Number(c.gmdMedio.toFixed(3))),
          backgroundColor: '#1d3557'
        }]
      },
      options: chartOpts({ indexAxis: 'y', scales: { x: { beginAtZero: true } } })
    });

    charts.compArroba = new Chart(document.getElementById('chartCompArroba'), {
      type: 'bar',
      data: {
        labels: comparacao.map(c => c.cliente),
        datasets: [{
          label: '@ produzida média por período',
          data: comparacao.map(c => Number(c.arrobaMedia.toFixed(2))),
          backgroundColor: '#e09f3e'
        }]
      },
      options: chartOpts({ indexAxis: 'y', scales: { x: { beginAtZero: true } } })
    });
  }

  function renderTabelaResumo(periodos) {
    if (!periodos.length) {
      els.tabelaResumoBody.innerHTML = `<tr><td colspan="7" class="hint">
        Para calcular o GMD, suba ao menos duas pesagens deste cliente em datas diferentes
        (ex: a pesagem do dia 0 e a de 90 dias depois).</td></tr>`;
      return;
    }
    els.tabelaResumoBody.innerHTML = periodos.map(p => `
      <tr>
        <td>${p.label}</td>
        <td>${p.dias}</td>
        <td>${fmtNum(p.pesoInicial)} Kg</td>
        <td>${fmtNum(p.pesoFinal)} Kg</td>
        <td>${fmtNum(p.gmd, 3)}</td>
        <td>${fmtNum(p.arrobaProduzida)}</td>
        <td>${p.custoPorArroba != null ? 'R$ ' + fmtNum(p.custoPorArroba) : '—'}</td>
      </tr>
    `).join('');
  }

  // estado inicial
  renderDashboard();
})();
