import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, QrCode, Share2, X } from 'lucide-react';

interface QrCodeModalProps {
  open: boolean;
  unitId: string;
  unitName: string;
  onClose: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function QrCodeModal({
  open,
  unitId,
  unitName,
  onClose,
  onNotify,
}: QrCodeModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?unit=${encodeURIComponent(unitId)}`
      : `/?unit=${encodeURIComponent(unitId)}`;

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    `Agende seu horário na ${unitName} pelo link exclusivo: ${targetUrl}`
  )}`;

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    QRCode.toCanvas(
      canvasRef.current,
      targetUrl,
      {
        width: 220,
        margin: 1,
        color: {
          dark: '#09090b',
          light: '#ffffff',
        },
      },
      (err) => {
        if (err) {
          onNotify('error', 'Não foi possível gerar a imagem do QR Code.');
        }
      }
    );
  }, [open, targetUrl, onNotify]);

  if (!open) return null;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      onNotify('success', 'Link exclusivo da barbearia copiado.');
    } catch {
      onNotify('error', 'Não foi possível copiar automaticamente. Selecione o link manualmente.');
    }
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `qrcode-${unitId}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onNotify('success', 'Arquivo PNG do QR Code baixado.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl max-w-sm w-full p-6 text-center space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
            <QrCode className="w-4 h-4" />
            <span>QR Code de Cadastro</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de QR Code"
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <h3 id="qr-modal-title" className="text-lg font-bold text-white">
            {unitName}
          </h3>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            Aponte a câmera do celular para cadastrar-se e agendar diretamente nesta unidade
          </p>
        </div>

        <div className="bg-white p-4 rounded-xl inline-block mx-auto">
          <canvas ref={canvasRef} className="block" />
        </div>

        <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-2.5 flex items-center justify-between gap-2">
          <span className="text-xs text-zinc-300 font-mono truncate select-all">{targetUrl}</span>
          <button
            type="button"
            onClick={handleCopyUrl}
            className="px-2.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Copy className="w-3 h-3" />
            <span>Copiar</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="py-2.5 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>Baixar PNG</span>
          </button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );
}
