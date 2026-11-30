import type { Locale } from './i18n';

type FooterCopy = {
  product: string; project: string; getStarted: string; deploy: string; faq: string;
  releases: string; changelog: string; issue: string; contributing: string; security: string;
  copyright: string; license: string;
};

export const footerCopy = {
  en: { product: 'Product', project: 'Project', getStarted: 'Get started', deploy: 'Deploy', faq: 'FAQ', releases: 'Releases', changelog: 'Changelog', issue: 'Report an issue', contributing: 'Contributing', security: 'Security', copyright: '© 2026 SwB contributors', license: 'Apache-2.0 License' },
  de: { product: 'Produkt', project: 'Projekt', getStarted: 'Erste Schritte', deploy: 'Bereitstellen', faq: 'FAQ', releases: 'Releases', changelog: 'Änderungsprotokoll', issue: 'Problem melden', contributing: 'Mitwirken', security: 'Sicherheit', copyright: '© 2026 SwB-Mitwirkende', license: 'Apache-2.0-Lizenz' },
  es: { product: 'Producto', project: 'Proyecto', getStarted: 'Primeros pasos', deploy: 'Desplegar', faq: 'Preguntas frecuentes', releases: 'Versiones', changelog: 'Registro de cambios', issue: 'Informar de un problema', contributing: 'Contribuir', security: 'Seguridad', copyright: '© 2026 colaboradores de SwB', license: 'Licencia Apache-2.0' },
  fr: { product: 'Produit', project: 'Projet', getStarted: 'Démarrer', deploy: 'Déployer', faq: 'FAQ', releases: 'Versions', changelog: 'Journal des modifications', issue: 'Signaler un problème', contributing: 'Contribuer', security: 'Sécurité', copyright: '© 2026 contributeurs de SwB', license: 'Licence Apache-2.0' },
  ja: { product: '製品', project: 'プロジェクト', getStarted: 'はじめに', deploy: 'デプロイ', faq: 'よくある質問', releases: 'リリース', changelog: '変更履歴', issue: '問題を報告', contributing: 'コントリビュート', security: 'セキュリティ', copyright: '© 2026 SwB コントリビューター', license: 'Apache-2.0 ライセンス' },
  ko: { product: '제품', project: '프로젝트', getStarted: '시작하기', deploy: '배포', faq: '자주 묻는 질문', releases: '릴리스', changelog: '변경 내역', issue: '문제 신고', contributing: '기여하기', security: '보안', copyright: '© 2026 SwB 기여자', license: 'Apache-2.0 라이선스' },
  'zh-Hans': { product: '产品', project: '项目', getStarted: '快速开始', deploy: '部署', faq: '常见问题', releases: '版本发布', changelog: '更新日志', issue: '报告问题', contributing: '参与贡献', security: '安全', copyright: '© 2026 SwB 贡献者', license: 'Apache-2.0 许可证' },
  'zh-Hant': { product: '產品', project: '專案', getStarted: '快速開始', deploy: '部署', faq: '常見問題', releases: '版本發佈', changelog: '更新日誌', issue: '回報問題', contributing: '參與貢獻', security: '安全性', copyright: '© 2026 SwB 貢獻者', license: 'Apache-2.0 授權條款' },
} satisfies Record<Locale, FooterCopy>;
