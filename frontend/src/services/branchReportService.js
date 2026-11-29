import api, { downloadFile, extractData } from './api'

export const branchReportService = {
  async list(params = {}) {
    return (await api.get('/branch-reports', { params })).data
  },

  async upload(formData) {
    return extractData(await api.post('/branch-reports/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    }))
  },

  async download(id, fileName) {
    await downloadFile(`/branch-reports/${id}/download`, fileName || 'branch-report')
  },

  async remove(id) {
    return extractData(await api.delete(`/branch-reports/${id}`))
  },
}

export default branchReportService
