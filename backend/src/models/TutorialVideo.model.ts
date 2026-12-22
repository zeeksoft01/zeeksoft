import mongoose, { Schema, Model } from 'mongoose';
import { TutorialVideo } from '../types';

const tutorialVideoSchema = new Schema<TutorialVideo>(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    description: { type: String, default: '', trim: true, maxlength: 600 },
    youtubeUrl: { type: String, required: true, trim: true },
    videoId: { type: String, required: true, trim: true, index: true },
    thumbnailUrl: { type: String, required: true, trim: true },
    displayOrder: { type: Number, default: 0, index: true },
    isPublished: { type: Boolean, default: true, index: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  {
    versionKey: false,
    toJSON: {
      transform: (_doc, ret) => {
        const obj = ret as Record<string, unknown>;
        delete obj._id;
        return obj;
      },
    },
  }
);

export const TutorialVideoModel: Model<TutorialVideo> =
  mongoose.models.TutorialVideo ||
  mongoose.model<TutorialVideo>('TutorialVideo', tutorialVideoSchema);
