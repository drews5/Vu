import { motion, useReducedMotion } from 'motion/react';
import { useLocation } from 'react-router-dom';
import { ReactNode } from 'react';

// Common animation variants that can be reused based on page content
export const pageVariants = {
    initial: {
        opacity: 0,
        y: 10,
    },
    animate: {
        opacity: 1,
        y: 0,
        transition: {
            duration: 0.28,
            ease: [0.22, 1, 0.36, 1] as const,
            staggerChildren: 0.025,
        },
    },
    exit: {
        opacity: 0,
        y: -6,
        transition: {
            duration: 0.18,
            ease: [0.22, 1, 0.36, 1] as const,
        },
    },
};

export const childVariants = {
    initial: {
        opacity: 0,
        y: 8,
    },
    animate: {
        opacity: 1,
        y: 0,
        transition: {
            duration: 0.28,
            ease: [0.22, 1, 0.36, 1] as const,
        },
    },
};

interface PageTransitionProps {
    children: ReactNode;
    className?: string;
    delay?: number;
}

export function PageTransition({ children, className = '', delay = 0 }: PageTransitionProps) {
    const location = useLocation();
    const reduceMotion = useReducedMotion();

    return (
        <motion.div
            key={location.pathname}
            initial={reduceMotion ? false : 'initial'}
            animate="animate"
            exit={reduceMotion ? undefined : 'exit'}
            variants={{
                ...pageVariants,
                animate: {
                    ...pageVariants.animate,
                    transition: {
                        ...pageVariants.animate.transition,
                        delay,
                    },
                },
            }}
            className={className}
        >
            {children}
        </motion.div>
    );
}
