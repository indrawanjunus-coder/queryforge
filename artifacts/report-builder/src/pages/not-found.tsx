import { Link } from "wouter";
import { AlertTriangle } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[80vh] w-full px-4 animate-in fade-in duration-500">
      <div className="w-24 h-24 bg-destructive/10 rounded-full flex items-center justify-center mb-6">
        <AlertTriangle className="w-12 h-12 text-destructive" />
      </div>
      <h1 className="text-4xl font-extrabold text-foreground tracking-tight mb-3">Page Not Found</h1>
      <p className="text-lg text-muted-foreground font-medium text-center mb-8 max-w-md">
        The report or page you are looking for doesn't exist or has been moved.
      </p>
      <Link href="/" className="bg-primary text-primary-foreground px-6 py-3 rounded-xl font-bold shadow-md hover:shadow-lg hover:-translate-y-0.5 hover:bg-primary/90 transition-all">
        Return to Dashboard
      </Link>
    </div>
  );
}
