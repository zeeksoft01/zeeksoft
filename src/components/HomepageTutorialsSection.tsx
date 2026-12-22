import React, { useEffect, useState } from 'react';
import { Play, PlayCircle, ExternalLink, Sparkles } from 'lucide-react';
import { TutorialVideo } from '../types';
import { getYouTubeEmbedUrl, getYouTubeWatchUrl } from '../utils/youtube';

interface HomepageTutorialsSectionProps {
  videos: TutorialVideo[];
}

export const HomepageTutorialsSection: React.FC<HomepageTutorialsSectionProps> = ({ videos }) => {
  const [selectedId, setSelectedId] = useState<string>(videos[0]?.id || '');
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    if (!videos.length) {
      setSelectedId('');
      setIsPlaying(false);
      return;
    }
    if (!videos.some((v) => v.id === selectedId)) {
      setSelectedId(videos[0].id);
      setIsPlaying(false);
    }
  }, [videos, selectedId]);

  if (!videos || videos.length === 0) {
    return null;
  }

  const activeVideo = videos.find((v) => v.id === selectedId) || videos[0];
  const embedUrl = getYouTubeEmbedUrl(activeVideo.youtubeUrl, true);
  const watchUrl = getYouTubeWatchUrl(activeVideo.youtubeUrl);

  const handleSelectVideo = (video: TutorialVideo) => {
    if (video.id === activeVideo.id) {
      setIsPlaying(true);
      return;
    }
    setSelectedId(video.id);
    setIsPlaying(true);
  };

  return (
    <section
      id="tutorials"
      className="py-16 sm:py-20 bg-[#F8FAFC] border-y border-slate-200/80"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-[#FF7900]">
              <PlayCircle className="w-4 h-4" />
              <span>Video Walkthroughs</span>
            </span>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#061B45] tracking-tight">
              How to Navigate &amp; Use the Website
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              Watch quick step-by-step video guides covering how to browse tools, complete orders smoothly, access downloads, and make the most of your account.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#061B45] bg-white border border-slate-200 px-3.5 py-2 rounded-xl self-start md:self-auto shadow-sm">
            <Sparkles className="w-4 h-4 text-[#FF7900]" />
            <span>{videos.length} {videos.length === 1 ? 'Video Guide' : 'Video Guides'} Available</span>
          </div>
        </div>

        {/* Main Theater Player + Playlist */}
        <div className={videos.length > 1 ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start' : 'max-w-4xl mx-auto'}>
          {/* Active Video Player */}
          <div className={`${videos.length > 1 ? 'lg:col-span-8' : ''} bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden`}>
            <div className="relative aspect-video bg-[#061B45]">
              {isPlaying && embedUrl ? (
                <iframe
                  key={activeVideo.id}
                  src={embedUrl}
                  title={activeVideo.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setIsPlaying(true)}
                  className="group relative w-full h-full block text-left focus:outline-none focus:ring-2 focus:ring-[#FF7900]"
                  aria-label={`Play ${activeVideo.title}`}
                >
                  <img
                    src={activeVideo.thumbnailUrl}
                    alt={activeVideo.title}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#061B45]/90 via-[#061B45]/25 to-transparent" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#FF7900] text-white flex items-center justify-center shadow-2xl shadow-orange-600/40 transition-transform duration-200 group-hover:scale-110">
                      <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-white ml-1" />
                    </span>
                  </div>
                  <div className="absolute bottom-4 left-4 right-4 sm:bottom-6 sm:left-6 sm:right-6 flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider bg-white/15 backdrop-blur-sm text-white px-2.5 py-1 rounded-md mb-1.5">
                        Click to Watch on Site
                      </span>
                      <h3 className="text-base sm:text-xl font-black text-white leading-snug line-clamp-2 drop-shadow">
                        {activeVideo.title}
                      </h3>
                    </div>
                  </div>
                </button>
              )}
            </div>

            <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <h3 className="text-base sm:text-lg font-black text-[#061B45] leading-snug">
                  {activeVideo.title}
                </h3>
                {activeVideo.description && (
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {activeVideo.description}
                  </p>
                )}
              </div>
              {watchUrl && (
                <a
                  href={watchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#061B45] text-xs font-bold whitespace-nowrap shrink-0 self-start transition-colors"
                >
                  <span>Watch on YouTube</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* Playlist Selector (when 2+ videos exist) */}
          {videos.length > 1 && (
            <div className="lg:col-span-4 bg-white rounded-3xl border border-slate-200 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Tutorial Playlist
                </h4>
                <span className="text-[11px] font-bold text-[#FF7900]">
                  {videos.length} Videos
                </span>
              </div>

              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {videos.map((video, idx) => {
                  const active = video.id === activeVideo.id;
                  return (
                    <button
                      key={video.id}
                      type="button"
                      onClick={() => handleSelectVideo(video)}
                      className={`w-full text-left p-2.5 rounded-2xl border flex items-center gap-3 transition-all ${
                        active
                          ? 'bg-[#061B45] border-[#061B45] text-white shadow-md'
                          : 'bg-slate-50 border-slate-200 text-[#061B45] hover:border-[#FF7900]/60 hover:bg-orange-50/40'
                      }`}
                    >
                      <div className="relative w-24 aspect-video rounded-xl overflow-hidden bg-slate-900 shrink-0">
                        <img
                          src={video.thumbnailUrl}
                          alt={video.title}
                          className="w-full h-full object-cover"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                          <span
                            className={`w-7 h-7 rounded-full flex items-center justify-center ${
                              active ? 'bg-[#FF7900] text-white' : 'bg-white/90 text-[#061B45]'
                            }`}
                          >
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </span>
                        </div>
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider block ${
                            active ? 'text-[#FF9200]' : 'text-slate-400'
                          }`}
                        >
                          {active ? 'Now Selected' : `Guide ${idx + 1}`}
                        </span>
                        <p className="text-xs font-extrabold leading-snug line-clamp-2">
                          {video.title}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Full Responsive Grid Browser when 4+ videos exist */}
        {videos.length >= 4 && (
          <div className="space-y-4">
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
              Browse All Tutorial Videos
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {videos.map((video) => {
                const active = video.id === activeVideo.id;
                return (
                  <button
                    key={`grid-${video.id}`}
                    type="button"
                    onClick={() => {
                      handleSelectVideo(video);
                      document.getElementById('tutorials')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className={`group text-left bg-white rounded-2xl border overflow-hidden shadow-sm hover:shadow-md transition-all ${
                      active ? 'border-[#FF7900] ring-2 ring-[#FF7900]/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="relative aspect-video bg-slate-900 overflow-hidden">
                      <img
                        src={video.thumbnailUrl}
                        alt={video.title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 flex items-center justify-center transition-colors">
                        <span className="w-10 h-10 rounded-full bg-[#FF7900] text-white flex items-center justify-center shadow-lg">
                          <Play className="w-4 h-4 fill-white ml-0.5" />
                        </span>
                      </div>
                    </div>
                    <div className="p-3.5 space-y-1">
                      <p className="text-xs font-extrabold text-[#061B45] line-clamp-2 leading-snug">
                        {video.title}
                      </p>
                      {video.description && (
                        <p className="text-[11px] text-slate-500 line-clamp-2">
                          {video.description}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
