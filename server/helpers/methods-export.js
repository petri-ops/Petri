/**
 * helpers/methods-export.js — GENERATE_METHODS_v1 + EXPORT_REPORT_v1 + EXPORT_SCRIPT_v1（2026-12-22 拆分：报告/上下文 helpers → methods-export-report.js）
 */

const packMethods = require('./pack/pack-methods');
const {
  _assertPublicPlotUrl,
  _gatherAnalysisContextForMethods,
  _serializeAnalysisForMethods,
  _renderMethodsParagraph,
  _getReportBrowser,
  _escapeHtml,
  _buildReportHtml,
  _embedPlotsAsDataUrls,
  _renderReportPdf,
  _cleanRScriptForExport,
  _scriptHeader
} = require('./pack/methods-export-report');

function _pythonPlaceholderValues(analysis) {
  const p = (analysis && analysis.params) || {};
  return {
    MIN_CELLS: p.minCells || 3,
    MIN_FEATURES: p.minFeatures || 200,
    MAX_FEATURES: p.maxFeatures || 5000,
    MAX_MT_PERCENT: p.maxMtPercent || 20,
    N_PCS: p.nPCs || 20,
    RESOLUTION: p.resolution || 0.5,
    MT_PATTERN: p.species === 'human' ? 'MT-' : 'mt-',
    GROUP1: p.group1 || 'GROUP_A',
    GROUP2: p.group2 || 'GROUP_B',
  };
}

function _renderPythonTemplate(lines, values) {
  return lines.map((line) => line.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_match, key) => (
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : ''
  ))).join('\n');
}

/**
 * Python equivalent is domain data from the installed pack
 * (provides.methods.pythonEquivalents); no pack -> honest generic fallback.
 */
function _pythonEquivalent(analysis, _dataset) {
  const type = analysis && analysis.type;
  const template = packMethods.getPythonEquivalent(type);
  if (template) return _renderPythonTemplate(template, _pythonPlaceholderValues(analysis));
  return [
    '# Python equivalent for analysis type "' + type + '" is not yet built into Petri.',
    '# Please refer to the R script and consult the relevant package documentation.',
    '',
  ].join('\n');
}

module.exports = {
  _gatherAnalysisContextForMethods,
  _serializeAnalysisForMethods,
  _renderMethodsParagraph,
  _getReportBrowser,
  _escapeHtml,
  _buildReportHtml,
  _embedPlotsAsDataUrls,
  _renderReportPdf,
  _cleanRScriptForExport,
  _scriptHeader,
  _pythonEquivalent,
};
