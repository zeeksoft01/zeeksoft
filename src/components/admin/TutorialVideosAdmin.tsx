import React, { useEffect, useState } from 'react';
import {
  PlayCircle,
  Plus,
  Trash2,
  Edit,
  Check,
  X,
  Loader2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { TutorialVideo } from '../../types';
import { api } from '../../api/client';
import { extractYouTubeVideoId, getYouTubeThumbnailUrl } from '../../utils/youtube';

interface TutorialVideosAdminProps {
  authToken: string;
  onChanged?: () => void;
}

export const TutorialVideosAdmin: React.FC<TutorialVideosAdminProps> = ({
  authToken,
  onChanged,
}) => {
  const [videos, setVideos] = useState<TutorialVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Add / Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [saving, setSaving] = useState(false);

  // Automatic preview state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<{
    videoId: string;
    thumbnailUrl: string;
    title: string;
    authorName?: string;
  } | null>(null);

  // Inline delete confirm
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadVideos = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.getAdminTutorials(authToken);
      setVideos(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tutorial videos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVideos();
  }, [authToken]);

  // Auto-fetch thumbnail & YouTube video title whenever admin pastes a valid YouTube link
  useEffect(() => {
    const trimmed = youtubeUrl.trim();
    const localId = extractYouTubeVideoId(trimmed);
    if (!localId) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }

    // Show immediate thumbnail preview instantly before oEmbed finishes
    setPreview((prev) =>
      prev?.videoId === localId
        ? prev
        : {
            videoId: localId,
            thumbnailUrl: getYouTubeThumbnailUrl(trimmed) || '',
            title: title || 'Loading YouTube video title...',
          }
    );

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const res = await api.previewAdminTutorial(authToken, trimmed);
        if (!cancelled) {
          setPreview({
            videoId: res.videoId,
            thumbnailUrl: res.thumbnailUrl,
            title: res.title,
            authorName: res.authorName,
          });
          if (!title.trim() && res.title) {
            setTitle(res.title);
          }
        }
      } catch {
        // Keep instant thumbnail fallback
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [youtubeUrl, authToken]);

  const resetForm = () => {
    setEditingId(null);
    setYoutubeUrl('');
    setTitle('');
    setDescription('');
    setIsPublished(true);
    setPreview(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!extractYouTubeVideoId(youtubeUrl)) {
      setError('Please paste a valid YouTube video URL (youtube.com/watch, youtu.be, shorts, or embed).');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await api.updateAdminTutorial(authToken, editingId, {
          youtubeUrl: youtubeUrl.trim(),
          title: title.trim() || undefined,
          description: description.trim(),
          isPublished,
        });
        setNotice('Tutorial video updated and synced to the homepage.');
      } else {
        await api.createAdminTutorial(authToken, {
          youtubeUrl: youtubeUrl.trim(),
          title: title.trim() || undefined,
          description: description.trim(),
          isPublished,
        });
        setNotice('YouTube tutorial added — it is now live on your homepage!');
      }
      resetForm();
      await loadVideos();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save tutorial video.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (video: TutorialVideo) => {
    setEditingId(video.id);
    setYoutubeUrl(video.youtubeUrl);
    setTitle(video.title);
    setDescription(video.description || '');
    setIsPublished(video.isPublished);
    setNotice('');
    setError('');
  };

  const handleTogglePublished = async (video: TutorialVideo) => {
    setError('');
    try {
      await api.updateAdminTutorial(authToken, video.id, { isPublished: !video.isPublished });
      await loadVideos();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update visibility.');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= videos.length) return;
    const current = videos[index];
    const swap = videos[target];
    setError('');
    try {
      await Promise.all([
        api.updateAdminTutorial(authToken, current.id, { displayOrder: target }),
        api.updateAdminTutorial(authToken, swap.id, { displayOrder: index }),
      ]);
      await loadVideos();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reorder videos.');
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    try {
      await api.deleteAdminTutorial(authToken, id);
      setConfirmDeleteId(null);
      if (editingId === id) resetForm();
      setNotice('Tutorial video removed from the homepage.');
      await loadVideos();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete tutorial video.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-black text-[#061B45] flex items-center gap-2">
            <PlayCircle className="w-6 h-6 text-[#FF7900]" />
            <span>Homepage YouTube Tutorial Videos</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Paste any YouTube video URL to automatically fetch its thumbnail and title and publish it in the homepage tutorial gallery. No fixed limit on videos.
          </p>
        </div>
        <button
          type="button"
          onClick={loadVideos}
          className="px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-[#061B45] inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}><X className="w-4 h-4" /></button>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5"><Check className="w-4 h-4" />{notice}</span>
          <button type="button" onClick={() => setNotice('')}><X className="w-4 h-4" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Add / Edit Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-base font-black text-[#061B45]">
              {editingId ? 'Edit Tutorial Video' : 'Add YouTube Tutorial Video'}
            </h4>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
              YouTube Video URL *
            </label>
            <input
              type="url"
              required
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 font-mono focus:outline-none focus:ring-2 focus:ring-[#FF7900]"
            />
          </div>

          {/* Automatic Thumbnail & Title Preview */}
          {preview && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 overflow-hidden">
              <div className="relative aspect-video bg-slate-900">
                <img
                  src={preview.thumbnailUrl}
                  alt={preview.title}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
                {previewLoading && (
                  <div className="absolute top-2 right-2 bg-black/70 text-white text-[10px] font-bold px-2 py-1 rounded-md inline-flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Fetching title...</span>
                  </div>
                )}
              </div>
              <div className="p-3 space-y-0.5">
                <p className="text-xs font-extrabold text-[#061B45] line-clamp-1">{preview.title}</p>
                {preview.authorName && (
                  <p className="text-[11px] text-slate-500">Channel: {preview.authorName}</p>
                )}
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
              Video Title <span className="text-slate-400 font-normal">(auto-filled from YouTube)</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Leave blank to use YouTube video title automatically"
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#FF7900]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
              Short Description (Optional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief summary of what visitors will learn in this guide..."
              className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#FF7900]"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              className="rounded border-slate-300 text-[#FF7900] focus:ring-[#FF7900]"
            />
            <span>Display immediately on the Homepage</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="btn-zeek-orange w-full py-3 rounded-xl text-xs font-extrabold uppercase tracking-wider inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            <span>{saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Tutorial Video'}</span>
          </button>
        </form>

        {/* Managed Video Library */}
        <div className="lg:col-span-7 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-base font-black text-[#061B45]">
              Saved Tutorial Videos ({videos.length})
            </h4>
            <span className="text-[11px] text-slate-500 font-semibold">
              {videos.filter((v) => v.isPublished).length} Live on Homepage
            </span>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#FF7900]" />
              <span>Loading tutorial videos...</span>
            </div>
          ) : videos.length === 0 ? (
            <div className="py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl p-6 space-y-2">
              <PlayCircle className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-600">No homepage tutorial videos yet</p>
              <p className="text-xs text-slate-400">
                Paste your first YouTube video link on the left and it will automatically appear on the homepage.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {videos.map((video, idx) => (
                <div
                  key={video.id}
                  className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row gap-3.5 items-start sm:items-center"
                >
                  <div className="w-full sm:w-32 aspect-video rounded-xl overflow-hidden bg-slate-900 shrink-0">
                    <img
                      src={video.thumbnailUrl}
                      alt={video.title}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-500">
                        #{idx + 1}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                          video.isPublished
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {video.isPublished ? 'Published' : 'Hidden'}
                      </span>
                    </div>
                    <h5 className="text-xs sm:text-sm font-black text-[#061B45] line-clamp-1">
                      {video.title}
                    </h5>
                    {video.description && (
                      <p className="text-[11px] text-slate-500 line-clamp-1">{video.description}</p>
                    )}
                    <a
                      href={video.youtubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-500 hover:text-[#FF7900]"
                    >
                      <span className="truncate max-w-[210px]">{video.youtubeUrl}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => handleMove(idx, -1)}
                      disabled={idx === 0}
                      title="Move Up"
                      className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMove(idx, 1)}
                      disabled={idx === videos.length - 1}
                      title="Move Down"
                      className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePublished(video)}
                      title={video.isPublished ? 'Hide from Homepage' : 'Show on Homepage'}
                      className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700"
                    >
                      {video.isPublished ? <Eye className="w-3.5 h-3.5 text-emerald-600" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(video)}
                      title="Edit Video"
                      className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-orange-50 text-[#061B45]"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteId === video.id ? (
                      <div className="flex items-center gap-1 ml-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(video.id)}
                          className="px-2 py-1 rounded bg-red-600 text-white text-[10px] font-bold"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded bg-slate-200 text-slate-700 text-[10px] font-bold"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(video.id)}
                        title="Delete Video"
                        className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
